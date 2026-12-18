// Supabase Edge Function: calculates recommended orders per supplier.
//
// It reads data with the caller's JWT, so Row Level Security applies, and
// runs the shared domain module (the same code the unit tests cover).
// It does not write anything: creating the draft order is a separate,
// explicit step (RPC upsert_draft_order) after the user reviews the numbers.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildRecommendations, type RecProductRow, toLocalDateTime } from '../_shared/domain/index.ts';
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

    type ProductRow = RecProductRow & { is_active: boolean };
    const stock = (itemsRes.data ?? [])
      .filter((it) => it.qty !== null && (it.products as unknown as ProductRow).is_active)
      .map((it) => ({ product: it.products as unknown as ProductRow, qty: Number(it.qty) }));
    const result = buildRecommendations({
      now,
      stockCountedBeforeService: cafe.stock_check_timing === 'before_service',
      suppliers: (suppliersRes.data ?? []).map((s) => ({ ...s, slots: s.supplier_order_schedules ?? [] })),
      stock,
      assumePastDeliveriesArrived: true,
      weeklyPlan: plansRes.data ?? [],
      overrides: overrides ?? [],
      incoming: incomingRes.data ?? [],
    });

    return json({ calculated_at: new Date().toISOString(), local_now: now, stock_check_id: check.id, suppliers: result });
  } catch (e) {
    console.error(e);
    return json({ error: 'internal_error', message: e instanceof Error ? e.message : String(e) }, 500);
  }
});
