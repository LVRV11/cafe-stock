// Supabase Edge Function: calculates recommended orders per supplier.
//
// It reads data with the caller's JWT, so Row Level Security applies, and
// runs the shared domain module (the same code the unit tests cover).
// It does not write anything: creating the draft order is a separate,
// explicit step (RPC upsert_draft_order) after the user reviews the numbers.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  buildPlanLookup,
  calculateOrder,
  findCoverageWindow,
  type IncomingDelivery,
  normaliseTime,
  type ScheduleSlot,
  toLocalDateTime,
  type Weekday,
  type WeeklyPlan,
} from '../_shared/domain/index.ts';
import { corsHeaders } from '../_shared/cors.ts';

interface RequestBody {
  stock_check_id: string;
  supplier_ids?: string[];
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'unauthorized' }, 401);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, (Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY"))!, {
    global: { headers: { Authorization: authHeader } },
  });

  let body: RequestBody;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  if (!body?.stock_check_id) return json({ error: 'stock_check_id_required' }, 400);

  try {
    const { data: check, error: checkErr } = await supabase
      .from('stock_checks')
      .select('id, cafe_id, status, check_date, completed_at, cafes(timezone, stock_check_timing)')
      .eq('id', body.stock_check_id)
      .single();
    if (checkErr || !check) return json({ error: 'stock_check_not_found' }, 404);
    if (check.status !== 'completed') return json({ error: 'stock_check_not_completed' }, 409);

    const cafe = check.cafes as unknown as { timezone: string; stock_check_timing: string };
    const now = toLocalDateTime(new Date(), cafe.timezone);
    // Stock counted on another day no longer describes today's shelves.
    if (check.check_date !== now.date) return json({ error: 'stale_stock_check', check_date: check.check_date }, 409);

    const cafeId = check.cafe_id as string;

    let suppliersQuery = supabase
      .from('suppliers')
      .select('id, name, default_cutoff_time, min_order_amount, supplier_order_schedules(order_weekday, cutoff_time, lead_days, we_order)')
      .eq('cafe_id', cafeId)
      .eq('is_active', true);
    if (body.supplier_ids?.length) suppliersQuery = suppliersQuery.in('id', body.supplier_ids);

    const [suppliersRes, itemsRes, plansRes, incomingRes] = await Promise.all([
      suppliersQuery,
      supabase
        .from('stock_check_items')
        .select('qty, products!inner(id, name, unit, supplier_id, pack_size, min_order_qty, safety_stock, price_per_pack, is_active)')
        .eq('stock_check_id', check.id),
      supabase.from('weekly_consumption_plans').select('product_id, weekday, qty').eq('cafe_id', cafeId),
      supabase.rpc('outstanding_deliveries', { p_cafe_id: cafeId, p_as_of: check.completed_at }),
    ]);
    for (const r of [suppliersRes, itemsRes, plansRes, incomingRes]) if (r.error) throw r.error;

    // Plan overrides only matter for the next few weeks.
    const { data: overrides, error: ovErr } = await supabase
      .from('plan_overrides')
      .select('product_id, date, qty')
      .eq('cafe_id', cafeId)
      .gte('date', now.date);
    if (ovErr) throw ovErr;

    const weekly = new Map<string, WeeklyPlan>();
    for (const p of plansRes.data ?? []) {
      const plan = weekly.get(p.product_id) ?? {};
      plan[p.weekday as Weekday] = Number(p.qty);
      weekly.set(p.product_id, plan);
    }
    const overridesByProduct = new Map<string, Record<string, number>>();
    for (const o of overrides ?? []) {
      const m = overridesByProduct.get(o.product_id) ?? {};
      m[o.date] = Number(o.qty);
      overridesByProduct.set(o.product_id, m);
    }
    const incomingByProduct = new Map<string, IncomingDelivery[]>();
    for (const i of incomingRes.data ?? []) {
      const list = incomingByProduct.get(i.product_id) ?? [];
      list.push({
        orderId: i.order_id,
        orderNumber: i.order_number,
        expectedDate: i.expected_delivery_date,
        outstandingQty: Number(i.outstanding_qty),
      });
      incomingByProduct.set(i.product_id, list);
    }

    type Product = {
      id: string; name: string; unit: string; supplier_id: string; pack_size: number;
      min_order_qty: number; safety_stock: number; price_per_pack: number | null; is_active: boolean;
    };
    const stockByProduct = new Map<string, { qty: number; product: Product }>();
    for (const it of itemsRes.data ?? []) {
      const product = it.products as unknown as Product;
      if (!product.is_active || it.qty === null) continue;
      stockByProduct.set(product.id, { qty: Number(it.qty), product });
    }

    const result = [];
    for (const s of suppliersRes.data ?? []) {
      // Only the days we chose to order on: the order must last until the next
      // of those, not until the next day the supplier would accept an order.
      const slots: ScheduleSlot[] = (s.supplier_order_schedules ?? []).filter((x) => x.we_order).map((x) => ({
        orderWeekday: x.order_weekday as Weekday,
        cutoffTime: normaliseTime(x.cutoff_time ?? s.default_cutoff_time),
        leadDays: x.lead_days,
      }));
      const window = findCoverageWindow(now, slots);
      const products = [...stockByProduct.values()].filter((p) => p.product.supplier_id === s.id);
      if (products.length === 0) continue;
      if (!window) {
        result.push({ supplier_id: s.id, supplier_name: s.name, error: 'no_schedule', lines: [] });
        continue;
      }
      const lines = products.map(({ qty, product }) => {
        const calc = calculateOrder({
          today: now.date,
          stockCountedBeforeService: cafe.stock_check_timing === 'before_service',
          deliveryDate: window.deliveryDate,
          nextDeliveryDate: window.nextDeliveryDate,
          currentStock: qty,
          plan: buildPlanLookup(weekly.get(product.id) ?? {}, overridesByProduct.get(product.id)),
          incoming: incomingByProduct.get(product.id) ?? [],
          safetyStock: Number(product.safety_stock),
          packSize: Number(product.pack_size),
          minOrderQty: Number(product.min_order_qty),
        });
        return { product_id: product.id, product_name: product.name, unit: product.unit,
                 price_per_pack: product.price_per_pack, calculation: calc };
      });
      const estimatedTotal = lines.reduce(
        (sum, l) => sum + (l.price_per_pack ?? 0) * l.calculation.packs, 0);
      result.push({
        supplier_id: s.id,
        supplier_name: s.name,
        order_date: window.current.orderDate,
        cutoff_time: window.current.cutoffTime,
        delivery_date: window.deliveryDate,
        next_delivery_date: window.nextDeliveryDate,
        estimated_total: Math.round(estimatedTotal * 100) / 100,
        below_min_order_amount: s.min_order_amount != null && estimatedTotal > 0 && estimatedTotal < Number(s.min_order_amount),
        lines,
      });
    }

    return json({ calculated_at: new Date().toISOString(), local_now: now, stock_check_id: check.id, suppliers: result });
  } catch (e) {
    console.error(e);
    return json({ error: 'internal_error', message: e instanceof Error ? e.message : String(e) }, 500);
  }
});
