/**
 * Core purchase calculation for one product.
 *
 * Rule: an order placed now must cover consumption from its own delivery
 * day (D1) up to, but not including, the next possible delivery (D2).
 * Current stock is only used to estimate what will be left on the morning
 * of D1. Anything eaten before D1 cannot be fixed by this order; it is
 * reported as a shortage warning instead.
 *
 * Ordered goods are never treated as stock. They are added on the day they
 * are expected, and only for the quantity still outstanding at the moment
 * of the stock check. This avoids double counting in both directions:
 * - goods received BEFORE the stock check are in the counted stock and have
 *   0 outstanding;
 * - goods received AFTER the stock check are not in the counted stock and are
 *   still outstanding, so they are added once.
 */
import { addDays, daysBetween, type IsoDate } from './dates.ts';
import type { PlanLookup } from './plan.ts';

export interface IncomingDelivery {
  orderId?: string;
  orderNumber?: string;
  expectedDate: IsoDate;
  /** Ordered minus received at the time of the stock check. */
  outstandingQty: number;
}

export interface CalculateOrderInput {
  /** Cafe-local date of the stock check / calculation. */
  today: IsoDate;
  /**
   * true  = stock was counted before today's service, so today's consumption
   *         is still ahead and is subtracted;
   * false = counted after service, today's consumption is already gone.
   */
  stockCountedBeforeService: boolean;
  /** Delivery date of the order being placed (D1). */
  deliveryDate: IsoDate;
  /** Next possible delivery after D1 (D2). Window = D1 … D2−1. */
  nextDeliveryDate: IsoDate;
  currentStock: number;
  plan: PlanLookup;
  incoming: IncomingDelivery[];
  safetyStock?: number;
  packSize: number;
  minOrderQty?: number;
}

export type CalcWarning =
  | { code: 'shortage_before_delivery'; qty: number; days: IsoDate[] }
  | { code: 'overdue_delivery_ignored'; orderNumber?: string; expectedDate: IsoDate; qty: number };

export interface DayLine {
  date: IsoDate;
  planned: number;
}

export interface CalculationResult {
  stockAtCheck: number;
  /** Days consumed from current stock before the delivery arrives. */
  daysBeforeDelivery: DayLine[];
  consumptionBeforeDelivery: number;
  incomingBeforeDelivery: number;
  shortageBeforeDelivery: number;
  expectedStockAtDelivery: number;
  windowStart: IsoDate;
  windowEndExclusive: IsoDate;
  windowDays: DayLine[];
  windowNeed: number;
  safetyStock: number;
  incomingInWindow: number;
  netNeed: number;
  /** After applying the minimum order quantity. */
  afterMinOrder: number;
  recommendedQty: number;
  packSize: number;
  packs: number;
  warnings: CalcWarning[];
}

const EPS = 1e-9;
/** Rounds away floating point noise (quantities can be decimals like 0.25 kg). */
export function round3(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

/** Rounds a positive quantity up to a whole number of packs. */
export function roundUpToPack(qty: number, packSize: number): { qty: number; packs: number } {
  if (!(packSize > 0)) throw new Error('packSize must be > 0');
  if (qty <= EPS) return { qty: 0, packs: 0 };
  const packs = Math.ceil(qty / packSize - EPS);
  return { qty: round3(packs * packSize), packs };
}

export function calculateOrder(input: CalculateOrderInput): CalculationResult {
  const {
    today,
    stockCountedBeforeService,
    deliveryDate: d1,
    nextDeliveryDate: d2,
    currentStock,
    plan,
    incoming,
    packSize,
  } = input;
  const safetyStock = input.safetyStock ?? 0;
  const minOrderQty = input.minOrderQty ?? 0;
  if (d2 <= d1) throw new Error('nextDeliveryDate must be after deliveryDate');
  if (d1 < today) throw new Error('deliveryDate must not be in the past');
  if (currentStock < 0) throw new Error('currentStock must be >= 0');

  const warnings: CalcWarning[] = [];

  // 1. Split outstanding deliveries: overdue (ignored + warned), before D1, inside window.
  //    Deliveries expected on or after D2 belong to later windows and are ignored.
  const firstConsumptionDay = stockCountedBeforeService ? today : addDays(today, 1);
  const incomingByDay = new Map<IsoDate, number>();
  let incomingBeforeDelivery = 0;
  let incomingInWindow = 0;
  let incomingAtDeliveryMorning = 0;
  for (const inc of incoming) {
    if (inc.outstandingQty <= EPS) continue;
    if (inc.expectedDate < today) {
      // Expected in the past but not received: we cannot know if it will come.
      // Counting it could cause a shortage, so we ignore it and ask the user
      // to record the receipt or move the date.
      warnings.push({
        code: 'overdue_delivery_ignored',
        orderNumber: inc.orderNumber,
        expectedDate: inc.expectedDate,
        qty: inc.outstandingQty,
      });
      continue;
    }
    if (inc.expectedDate < d1) {
      incomingBeforeDelivery += inc.outstandingQty;
      // Arrives today but stock was counted after service: it is available
      // from the next consumption day.
      const day = inc.expectedDate < firstConsumptionDay ? firstConsumptionDay : inc.expectedDate;
      if (day >= d1) incomingAtDeliveryMorning += inc.outstandingQty;
      else incomingByDay.set(day, (incomingByDay.get(day) ?? 0) + inc.outstandingQty);
    } else if (inc.expectedDate < d2) {
      incomingInWindow += inc.outstandingQty;
    }
  }

  // 2. Simulate day by day until the delivery. Stock cannot go below zero:
  //    what is missing on a day is a shortage, not a debt carried forward.
  const daysBeforeDelivery: DayLine[] = [];
  let stock = currentStock;
  let consumption = 0;
  let shortage = 0;
  const shortageDays: IsoDate[] = [];
  for (const date of daysBetween(firstConsumptionDay, d1)) {
    const planned = plan(date);
    daysBeforeDelivery.push({ date, planned });
    consumption += planned;
    stock += incomingByDay.get(date) ?? 0;
    stock -= planned;
    if (stock < -EPS) {
      shortage += -stock;
      shortageDays.push(date);
      stock = 0;
    }
  }
  stock += incomingAtDeliveryMorning;
  if (shortage > EPS) {
    warnings.push({ code: 'shortage_before_delivery', qty: round3(shortage), days: shortageDays });
  }

  // 3. Need for the coverage window D1 … D2−1.
  const windowDays = daysBetween(d1, d2).map((date) => ({ date, planned: plan(date) }));
  const windowNeed = windowDays.reduce((s, d) => s + d.planned, 0);

  // 4. Net need and rounding.
  const netNeed = Math.max(0, windowNeed + safetyStock - stock - incomingInWindow);
  const afterMinOrder = netNeed > EPS ? Math.max(netNeed, minOrderQty) : 0;
  const rounded = roundUpToPack(afterMinOrder, packSize);

  return {
    stockAtCheck: currentStock,
    daysBeforeDelivery,
    consumptionBeforeDelivery: round3(consumption),
    incomingBeforeDelivery: round3(incomingBeforeDelivery),
    shortageBeforeDelivery: round3(shortage),
    expectedStockAtDelivery: round3(stock),
    windowStart: d1,
    windowEndExclusive: d2,
    windowDays,
    windowNeed: round3(windowNeed),
    safetyStock,
    incomingInWindow: round3(incomingInWindow),
    netNeed: round3(netNeed),
    afterMinOrder: round3(afterMinOrder),
    recommendedQty: rounded.qty,
    packSize,
    packs: rounded.packs,
    warnings,
  };
}
