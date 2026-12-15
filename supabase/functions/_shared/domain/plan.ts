import { type IsoDate, type Weekday, weekdayOf } from './dates.ts';

/** Planned consumption per ISO weekday (1 = Monday). Missing days count as 0. */
export type WeeklyPlan = Partial<Record<Weekday, number>>;
/** Temporary plan changes for specific dates, which win over the weekly plan. */
export type PlanOverrides = Record<IsoDate, number>;

export type PlanLookup = (date: IsoDate) => number;

export function buildPlanLookup(weekly: WeeklyPlan, overrides: PlanOverrides = {}): PlanLookup {
  return (date) => {
    if (Object.prototype.hasOwnProperty.call(overrides, date)) return overrides[date];
    return weekly[weekdayOf(date)] ?? 0;
  };
}
