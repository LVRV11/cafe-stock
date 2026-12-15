import { describe, expect, it } from 'vitest';
import {
  buildPlanLookup,
  calculateOrder,
  findCoverageWindow,
  type IncomingDelivery,
  type LocalDateTime,
  type ScheduleSlot,
  toLocalDateTime,
  type WeeklyPlan,
} from '../../supabase/functions/_shared/domain/index.ts';

// 2026-12-14 is a Monday.
const MON = '2026-12-14';
const WED = '2026-12-16';
const FRI = '2026-12-18';

const supplierA: ScheduleSlot[] = [
  { orderWeekday: 1, cutoffTime: '14:00', leadDays: 1 }, // Mon -> Tue
  { orderWeekday: 3, cutoffTime: '14:00', leadDays: 1 }, // Wed -> Thu
  { orderWeekday: 5, cutoffTime: '14:00', leadDays: 1 }, // Fri -> Sat
];
const supplierB: ScheduleSlot[] = [
  { orderWeekday: 2, cutoffTime: '12:00', leadDays: 1 }, // Tue -> Wed
  { orderWeekday: 5, cutoffTime: '12:00', leadDays: 1 }, // Fri -> Sat
];
const supplierC: ScheduleSlot[] = [
  { orderWeekday: 1, cutoffTime: '12:00', leadDays: 3 }, // Mon -> Thu
];

// Chicken plan from the spec, kg.
const chicken: WeeklyPlan = { 1: 15, 2: 12, 3: 14, 4: 15, 5: 20, 6: 25, 7: 20 };

function calc(opts: {
  now: LocalDateTime;
  slots: ScheduleSlot[];
  stock: number;
  plan?: WeeklyPlan;
  overrides?: Record<string, number>;
  incoming?: IncomingDelivery[];
  pack?: number;
  moq?: number;
  safety?: number;
  beforeService?: boolean;
}) {
  const w = findCoverageWindow(opts.now, opts.slots);
  if (!w) throw new Error('no window');
  const result = calculateOrder({
    today: opts.now.date,
    stockCountedBeforeService: opts.beforeService ?? true,
    deliveryDate: w.deliveryDate,
    nextDeliveryDate: w.nextDeliveryDate,
    currentStock: opts.stock,
    plan: buildPlanLookup(opts.plan ?? chicken, opts.overrides),
    incoming: opts.incoming ?? [],
    packSize: opts.pack ?? 5,
    minOrderQty: opts.moq,
    safetyStock: opts.safety,
  });
  return { w, r: result };
}

describe('coverage window', () => {
  it('Supplier A on Monday morning: deliver Tue, next delivery Thu', () => {
    const w = findCoverageWindow({ date: MON, time: '09:00' }, supplierA)!;
    expect(w.current.orderDate).toBe(MON);
    expect(w.deliveryDate).toBe('2026-12-15');
    expect(w.nextDeliveryDate).toBe('2026-12-17');
  });

  it('after cut-off the next order day is used', () => {
    const w = findCoverageWindow({ date: MON, time: '14:00' }, supplierA)!;
    expect(w.current.orderDate).toBe(WED);
    expect(w.deliveryDate).toBe('2026-12-17');
    expect(w.nextDeliveryDate).toBe('2026-12-19');
  });

  it('suppliers with different schedules get different windows on the same day', () => {
    const now = { date: MON, time: '09:00' };
    const b = findCoverageWindow(now, supplierB)!;
    expect(b.current.orderDate).toBe('2026-12-15'); // next order day is Tue
    expect([b.deliveryDate, b.nextDeliveryDate]).toEqual(['2026-12-16', '2026-12-19']);
    const c = findCoverageWindow(now, supplierC)!;
    expect([c.deliveryDate, c.nextDeliveryDate]).toEqual(['2026-12-17', '2026-12-24']);
  });

  it('window crosses the weekend', () => {
    const w = findCoverageWindow({ date: FRI, time: '09:00' }, supplierA)!;
    expect([w.deliveryDate, w.nextDeliveryDate]).toEqual(['2026-12-19', '2026-12-22']);
  });

  it('no slots → no window', () => {
    expect(findCoverageWindow({ date: MON, time: '09:00' }, [])).toBeNull();
  });

  it('changing the schedule changes the window', () => {
    const now = { date: MON, time: '09:00' };
    const before = findCoverageWindow(now, supplierA)!;
    const changed: ScheduleSlot[] = [
      { orderWeekday: 1, cutoffTime: '14:00', leadDays: 1 },
      { orderWeekday: 4, cutoffTime: '14:00', leadDays: 1 }, // Wed slot moved to Thu
    ];
    const after = findCoverageWindow(now, changed)!;
    expect(before.nextDeliveryDate).toBe('2026-12-17');
    expect(after.nextDeliveryDate).toBe('2026-12-18');
  });
});

describe('calculateOrder', () => {
  const monMorning = { date: MON, time: '09:40' };

  it('insufficient stock: Supplier A Monday, stock 18 → 25 kg', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18 });
    expect(r.consumptionBeforeDelivery).toBe(15);
    expect(r.expectedStockAtDelivery).toBe(3);
    expect(r.windowNeed).toBe(26);
    expect(r.netNeed).toBe(23);
    expect(r.recommendedQty).toBe(25);
    expect(r.packs).toBe(5);
    expect(r.warnings).toEqual([]);
  });

  it('enough stock → nothing to order', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 41 });
    expect(r.expectedStockAtDelivery).toBe(26);
    expect(r.recommendedQty).toBe(0);
  });

  it('stock above the weekly need → nothing to order', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 200 });
    expect(r.recommendedQty).toBe(0);
    expect(r.netNeed).toBe(0);
  });

  it('spec example (Supplier C): shortage before delivery is a warning, not an order', () => {
    const { r } = calc({ now: monMorning, slots: supplierC, stock: 18 });
    expect(r.shortageBeforeDelivery).toBe(23);
    expect(r.expectedStockAtDelivery).toBe(0);
    expect(r.windowNeed).toBe(121); // Thu..next Wed
    expect(r.recommendedQty).toBe(125);
    expect(r.warnings).toEqual([
      { code: 'shortage_before_delivery', qty: 23, days: ['2026-12-15', '2026-12-16'] },
    ]);
  });

  it('next delivery after the weekend: Friday stock 30 → 50 kg', () => {
    const { r } = calc({ now: { date: FRI, time: '10:00' }, slots: supplierA, stock: 30 });
    expect(r.expectedStockAtDelivery).toBe(10);
    expect(r.windowNeed).toBe(60);
    expect(r.recommendedQty).toBe(50);
  });

  it('confirmed order not yet received, arriving inside the window, is not ordered twice', () => {
    const incoming = [{ orderNumber: 'ORD-1', expectedDate: '2026-12-15', outstandingQty: 20 }];
    // This incoming arrives on D1 (Tue), so it is in the window.
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18, incoming });
    expect(r.incomingInWindow).toBe(20);
    expect(r.netNeed).toBe(3);
    expect(r.recommendedQty).toBe(5);
  });

  it('partially received order: only the outstanding remainder counts', () => {
    // Tue: 15 of 25 kg arrived, remaining 10 kg expected today (Wed).
    const incoming = [{ orderNumber: 'ORD-2', expectedDate: WED, outstandingQty: 10 }];
    const { r } = calc({ now: { date: WED, time: '09:00' }, slots: supplierA, stock: 13, incoming });
    expect(r.incomingBeforeDelivery).toBe(10);
    expect(r.expectedStockAtDelivery).toBe(9);
    expect(r.windowNeed).toBe(35);
    expect(r.recommendedQty).toBe(30);
  });

  it('fully received order (0 outstanding) is not counted again', () => {
    const incoming = [{ expectedDate: MON, outstandingQty: 0 }];
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18, incoming });
    expect(r.recommendedQty).toBe(25);
  });

  it('deliveries after the window are ignored', () => {
    const incoming = [{ expectedDate: '2026-12-17', outstandingQty: 100 }];
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18, incoming });
    expect(r.incomingInWindow).toBe(0);
    expect(r.recommendedQty).toBe(25);
  });

  it('overdue undelivered order is ignored and flagged', () => {
    const incoming = [{ orderNumber: 'ORD-0', expectedDate: '2026-12-12', outstandingQty: 30 }];
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18, incoming });
    expect(r.recommendedQty).toBe(25);
    expect(r.warnings[0]).toMatchObject({ code: 'overdue_delivery_ignored', orderNumber: 'ORD-0' });
  });

  it('zero demand on the window days → nothing to order', () => {
    const plan = { ...chicken, 2: 0, 3: 0 };
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18, plan });
    expect(r.windowNeed).toBe(0);
    expect(r.recommendedQty).toBe(0);
  });

  it('a date override (temporary plan change) wins over the weekly plan', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18, overrides: { '2026-12-16': 40 } });
    expect(r.windowNeed).toBe(52);
    expect(r.recommendedQty).toBe(50);
  });

  it('rounds up to whole packs', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18, pack: 6 });
    expect(r.recommendedQty).toBe(24); // 23 → 4 packs of 6
    expect(r.packs).toBe(4);
  });

  it('exact multiple of pack size is not rounded further', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 21, pack: 5 });
    expect(r.netNeed).toBe(20);
    expect(r.recommendedQty).toBe(20);
  });

  it('applies the minimum order quantity before rounding', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 38, moq: 10 });
    expect(r.netNeed).toBe(3);
    expect(r.recommendedQty).toBe(10);
  });

  it('minimum order quantity does not force an order when nothing is needed', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 60, moq: 10 });
    expect(r.recommendedQty).toBe(0);
  });

  it('decimal quantities do not produce floating point noise', () => {
    const plan = { 1: 0.3, 2: 0.1, 3: 0.2 } as WeeklyPlan;
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 0.35, plan, pack: 0.1 });
    // left at Tue morning 0.05, need 0.3, net 0.25 → 3 × 0.1
    expect(r.netNeed).toBe(0.25);
    expect(r.recommendedQty).toBe(0.3);
  });

  it('safety stock is added to the need', () => {
    const { r } = calc({ now: monMorning, slots: supplierA, stock: 18, safety: 5 });
    expect(r.netNeed).toBe(28);
    expect(r.recommendedQty).toBe(30);
  });

  it('stock counted after service: today is not subtracted again', () => {
    const { r } = calc({ now: { date: MON, time: '09:00' }, slots: supplierA, stock: 3, beforeService: false });
    expect(r.consumptionBeforeDelivery).toBe(0);
    expect(r.expectedStockAtDelivery).toBe(3);
    expect(r.recommendedQty).toBe(25);
  });

  it('delivery arriving mid-period cannot cover an earlier shortage', () => {
    // Supplier C: Mon stock 5, extra 30 kg expected Wed.
    const incoming = [{ expectedDate: WED, outstandingQty: 30 }];
    const { r } = calc({ now: monMorning, slots: supplierC, stock: 5, incoming });
    // Mon: 5-15 → short 10; Tue: short 12; Wed: +30-14 = 16 left.
    expect(r.shortageBeforeDelivery).toBe(22);
    expect(r.expectedStockAtDelivery).toBe(16);
    expect(r.recommendedQty).toBe(105); // 121 - 16 = 105
  });
});

describe('time zone', () => {
  it('converts to Amsterdam wall-clock time across DST', () => {
    expect(toLocalDateTime(new Date('2026-12-14T22:30:00Z'), 'Europe/Amsterdam')).toEqual({
      date: '2026-12-14',
      time: '23:30',
    });
    expect(toLocalDateTime(new Date('2026-12-14T23:30:00Z'), 'Europe/Amsterdam').date).toBe('2026-12-15');
    expect(toLocalDateTime(new Date('2026-07-01T22:30:00Z'), 'Europe/Amsterdam')).toEqual({
      date: '2026-07-02',
      time: '00:30',
    });
  });
});
