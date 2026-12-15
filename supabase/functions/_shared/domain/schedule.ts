/**
 * Supplier schedule logic.
 *
 * A supplier schedule is a list of slots: "order on weekday X before cut-off,
 * delivered N days later". Order days and delivery days are always stored as
 * pairs, so we always know which delivery belongs to which order.
 */
import { addDays, type IsoDate, type LocalDateTime, normaliseTime, type Weekday, weekdayOf } from './dates.ts';

export interface ScheduleSlot {
  orderWeekday: Weekday;
  /** Cut-off on the order day, "HH:MM" in cafe time. */
  cutoffTime: string;
  /** Days from order date to delivery date (0 = same day). */
  leadDays: number;
}

export interface OrderOpportunity {
  orderDate: IsoDate;
  cutoffTime: string;
  deliveryDate: IsoDate;
}

export interface CoverageWindow {
  /** The order we can still place now. */
  current: OrderOpportunity;
  /** Delivery date of the current order: the window starts here. */
  deliveryDate: IsoDate;
  /** First delivery of any later order: the window ends the day before. */
  nextDeliveryDate: IsoDate;
}

/** How far ahead we look for order slots. Two full weeks plus margin. */
const LOOKAHEAD_DAYS = 21;

/**
 * Lists order opportunities from "now" onwards, sorted by order date and
 * delivery date. A slot on today's date is skipped once its cut-off has passed.
 */
export function upcomingOrderOpportunities(
  now: LocalDateTime,
  slots: ScheduleSlot[],
  lookaheadDays = LOOKAHEAD_DAYS,
): OrderOpportunity[] {
  const nowTime = normaliseTime(now.time);
  const out: OrderOpportunity[] = [];
  for (let i = 0; i < lookaheadDays; i++) {
    const date = addDays(now.date, i);
    const wd = weekdayOf(date);
    for (const slot of slots) {
      if (slot.orderWeekday !== wd) continue;
      const cutoff = normaliseTime(slot.cutoffTime);
      if (i === 0 && nowTime >= cutoff) continue; // cut-off passed today
      out.push({ orderDate: date, cutoffTime: cutoff, deliveryDate: addDays(date, slot.leadDays) });
    }
  }
  return out.sort((a, b) =>
    a.orderDate === b.orderDate
      ? a.deliveryDate.localeCompare(b.deliveryDate)
      : a.orderDate.localeCompare(b.orderDate),
  );
}

/**
 * Finds the period that an order placed now has to cover.
 *
 * - current order = the first opportunity whose cut-off has not passed;
 * - window start  = its delivery date (D1);
 * - window end    = the earliest delivery of any LATER order that arrives
 *                   after D1 (D2). The window is D1 … D2−1.
 *
 * Returns null when the supplier has no slots.
 */
export function findCoverageWindow(now: LocalDateTime, slots: ScheduleSlot[]): CoverageWindow | null {
  if (slots.length === 0) return null;
  const opps = upcomingOrderOpportunities(now, slots);
  if (opps.length === 0) return null;
  const current = opps[0];
  const later = opps
    .filter((o) => o.orderDate > current.orderDate && o.deliveryDate > current.deliveryDate)
    .map((o) => o.deliveryDate)
    .sort();
  if (later.length === 0) return null;
  return { current, deliveryDate: current.deliveryDate, nextDeliveryDate: later[0] };
}

/** Delivery weekdays derived from slots, for display. */
export function deliveryWeekdays(slots: ScheduleSlot[]): Weekday[] {
  const set = new Set<Weekday>();
  for (const s of slots) set.add((((s.orderWeekday - 1 + s.leadDays) % 7) + 1) as Weekday);
  return [...set].sort();
}

/** Lead days from an order weekday to a delivery weekday (0–6). */
export function leadDaysBetween(orderWeekday: Weekday, deliveryWeekday: Weekday): number {
  return (deliveryWeekday - orderWeekday + 7) % 7;
}
