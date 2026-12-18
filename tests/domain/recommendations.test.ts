import { describe, expect, it } from 'vitest';
import { buildRecommendations, type RecInput } from '../../supabase/functions/_shared/domain/index.ts';

// 2026-12-14 is a Monday.
const product = (id: string, supplier: string, extra: Partial<RecInput['stock'][number]['product']> = {}) => ({
  id, name: id, unit: 'kg', supplier_id: supplier, pack_size: 5, min_order_qty: 0, safety_stock: 0, price_per_pack: 10, ...extra,
});

const base = (): RecInput => ({
  now: { date: '2026-12-14', time: '09:00' },
  stockCountedBeforeService: true,
  suppliers: [
    {
      id: 'A', name: 'Alpha', default_cutoff_time: '14:00', min_order_amount: 100,
      slots: [
        { order_weekday: 1, cutoff_time: null, lead_days: 1, we_order: true },
        { order_weekday: 3, cutoff_time: null, lead_days: 1, we_order: false },
        { order_weekday: 5, cutoff_time: null, lead_days: 1, we_order: true },
      ],
    },
    { id: 'B', name: 'Beta', default_cutoff_time: '12:00', min_order_amount: null, slots: [] },
    { id: 'C', name: 'Gamma', default_cutoff_time: '12:00', min_order_amount: null, slots: [{ order_weekday: 3, cutoff_time: null, lead_days: 1 }] },
  ],
  stock: [
    { product: product('chicken', 'A'), qty: 18 },
    { product: product('beans', 'B'), qty: 1 },
    { product: product('rice', 'C'), qty: 3 },
  ],
  weeklyPlan: [1, 2, 3, 4, 5, 6, 7].flatMap((d) => [
    { product_id: 'chicken', weekday: d, qty: 10 },
    { product_id: 'rice', weekday: d, qty: 1 },
  ]),
  overrides: [],
  incoming: [],
});

describe('buildRecommendations', () => {
  it('uses only the days we order on (we_order) for the window', () => {
    const [a] = buildRecommendations(base());
    expect(a.supplier_name).toBe('Alpha');
    // Mon order -> Tue delivery; Wed is allowed but not used, so next is Fri -> Sat.
    expect(a.delivery_date).toBe('2026-12-15');
    expect(a.next_delivery_date).toBe('2026-12-19');
    const c = a.lines[0].calculation;
    // Stock 18 - Mon 10 = 8 at Tue; need Tue..Fri = 40; 40 - 8 = 32 -> 7 packs of 5 = 35.
    expect(c.expectedStockAtDelivery).toBe(8);
    expect(c.windowNeed).toBe(40);
    expect(c.recommendedQty).toBe(35);
    expect(a.estimated_total).toBe(70);
    expect(a.below_min_order_amount).toBe(true);
  });

  it('reports suppliers without a schedule and sorts by order date', () => {
    const res = buildRecommendations(base());
    expect(res.map((r) => r.supplier_id)).toEqual(['A', 'C', 'B']);
    expect(res[2].error).toBe('no_schedule');
    expect(res[1].order_date).toBe('2026-12-16');
  });

  it('applies date overrides and incoming deliveries', () => {
    const input = base();
    input.overrides = [{ product_id: 'chicken', date: '2026-12-18', qty: 30 }];
    input.incoming = [{ product_id: 'chicken', expected_delivery_date: '2026-12-16', outstanding_qty: 10, order_number: 'X' }];
    const [a] = buildRecommendations(input);
    const c = a.lines[0].calculation;
    expect(c.windowNeed).toBe(60);
    expect(c.incomingInWindow).toBe(10);
    // 60 - 8 - 10 = 42 -> 9 packs = 45
    expect(c.recommendedQty).toBe(45);
  });

  it('skips suppliers with nothing counted', () => {
    const input = base();
    input.stock = input.stock.filter((s) => s.product.supplier_id !== 'C');
    expect(buildRecommendations(input).map((r) => r.supplier_id)).toEqual(['A', 'B']);
  });
});

describe('past deliveries', () => {
  it('are treated as arrived when receipts are not recorded', () => {
    const input = base();
    input.incoming = [{ product_id: 'chicken', expected_delivery_date: '2026-12-12', outstanding_qty: 10, order_number: 'OLD' }];
    const warned = buildRecommendations(input)[0].lines[0].calculation;
    expect(warned.warnings.map((w) => w.code)).toEqual(['overdue_delivery_ignored']);
    const quiet = buildRecommendations({ ...input, assumePastDeliveriesArrived: true })[0].lines[0].calculation;
    expect(quiet.warnings).toEqual([]);
    expect(quiet.recommendedQty).toBe(warned.recommendedQty);
  });
});
