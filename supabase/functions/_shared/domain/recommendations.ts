/**
 * Builds order recommendations for every supplier from raw rows.
 *
 * Shared by the Edge Function and the web app so both give the same numbers.
 * Pure: no I/O, no clock (the caller passes "now" in cafe time).
 */
import { calculateOrder, type CalculationResult, type IncomingDelivery } from './calculateOrder.ts';
import { type LocalDateTime, normaliseTime, type Weekday } from './dates.ts';
import { buildPlanLookup, type WeeklyPlan } from './plan.ts';
import { findCoverageWindow, type ScheduleSlot } from './schedule.ts';

export interface RecSupplierRow {
  id: string;
  name: string;
  default_cutoff_time: string;
  min_order_amount: number | null;
  slots: { order_weekday: number; cutoff_time: string | null; lead_days: number; we_order?: boolean }[];
}

export interface RecProductRow {
  id: string;
  name: string;
  unit: string;
  supplier_id: string;
  pack_size: number;
  min_order_qty: number;
  safety_stock: number;
  price_per_pack: number | null;
}

export interface RecInput {
  now: LocalDateTime;
  stockCountedBeforeService: boolean;
  suppliers: RecSupplierRow[];
  /** Counted stock per product (only products in the stock check). */
  stock: { product: RecProductRow; qty: number }[];
  weeklyPlan: { product_id: string; weekday: number; qty: number }[];
  overrides: { product_id: string; date: string; qty: number }[];
  /**
   * true = an order whose delivery date has passed is treated as delivered:
   * its goods are in the counted stock. Used when receipts are not recorded
   * in the app (the morning count is the source of truth).
   */
  assumePastDeliveriesArrived?: boolean;
  incoming: { order_id?: string; order_number?: string; product_id: string; expected_delivery_date: string; outstanding_qty: number }[];
}

export interface RecLine {
  product_id: string;
  product_name: string;
  unit: string;
  price_per_pack: number | null;
  calculation: CalculationResult;
}

export interface RecSupplier {
  supplier_id: string;
  supplier_name: string;
  /** Set when no order can be calculated for this supplier. */
  error?: 'no_schedule';
  order_date?: string;
  cutoff_time?: string;
  delivery_date?: string;
  next_delivery_date?: string;
  min_order_amount?: number | null;
  estimated_total?: number;
  below_min_order_amount?: boolean;
  lines: RecLine[];
}

export function buildRecommendations(input: RecInput): RecSupplier[] {
  const weekly = new Map<string, WeeklyPlan>();
  for (const p of input.weeklyPlan) {
    const plan = weekly.get(p.product_id) ?? {};
    plan[p.weekday as Weekday] = Number(p.qty);
    weekly.set(p.product_id, plan);
  }
  const overrides = new Map<string, Record<string, number>>();
  for (const o of input.overrides) {
    const m = overrides.get(o.product_id) ?? {};
    m[o.date] = Number(o.qty);
    overrides.set(o.product_id, m);
  }
  const incoming = new Map<string, IncomingDelivery[]>();
  for (const i of input.incoming) {
    if (input.assumePastDeliveriesArrived && i.expected_delivery_date < input.now.date) continue;
    const list = incoming.get(i.product_id) ?? [];
    list.push({
      orderId: i.order_id,
      orderNumber: i.order_number,
      expectedDate: i.expected_delivery_date,
      outstandingQty: Number(i.outstanding_qty),
    });
    incoming.set(i.product_id, list);
  }

  const out: RecSupplier[] = [];
  for (const s of input.suppliers) {
    const products = input.stock.filter((x) => x.product.supplier_id === s.id);
    if (products.length === 0) continue;
    // Only the days we chose to order on: the order must last until the next
    // of those, not until the next day the supplier would accept an order.
    const slots: ScheduleSlot[] = s.slots
      .filter((x) => x.we_order !== false)
      .map((x) => ({
        orderWeekday: x.order_weekday as Weekday,
        cutoffTime: normaliseTime(x.cutoff_time ?? s.default_cutoff_time),
        leadDays: x.lead_days,
      }));
    const window = findCoverageWindow(input.now, slots);
    if (!window) {
      out.push({ supplier_id: s.id, supplier_name: s.name, error: 'no_schedule', lines: [] });
      continue;
    }
    const lines: RecLine[] = products
      .map(({ qty, product }) => ({
        product_id: product.id,
        product_name: product.name,
        unit: product.unit,
        price_per_pack: product.price_per_pack,
        calculation: calculateOrder({
          today: input.now.date,
          stockCountedBeforeService: input.stockCountedBeforeService,
          deliveryDate: window.deliveryDate,
          nextDeliveryDate: window.nextDeliveryDate,
          currentStock: Number(qty),
          plan: buildPlanLookup(weekly.get(product.id) ?? {}, overrides.get(product.id)),
          incoming: incoming.get(product.id) ?? [],
          safetyStock: Number(product.safety_stock),
          packSize: Number(product.pack_size),
          minOrderQty: Number(product.min_order_qty),
        }),
      }))
      .sort((a, b) => a.product_name.localeCompare(b.product_name));
    const total = lines.reduce((sum, l) => sum + (l.price_per_pack ?? 0) * l.calculation.packs, 0);
    out.push({
      supplier_id: s.id,
      supplier_name: s.name,
      order_date: window.current.orderDate,
      cutoff_time: window.current.cutoffTime,
      delivery_date: window.deliveryDate,
      next_delivery_date: window.nextDeliveryDate,
      min_order_amount: s.min_order_amount,
      estimated_total: Math.round(total * 100) / 100,
      below_min_order_amount: s.min_order_amount != null && total > 0 && total < Number(s.min_order_amount),
      lines,
    });
  }
  return out.sort((a, b) =>
    (a.order_date ?? '9999').localeCompare(b.order_date ?? '9999') || a.supplier_name.localeCompare(b.supplier_name));
}
