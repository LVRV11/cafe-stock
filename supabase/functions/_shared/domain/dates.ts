/**
 * Date helpers for business dates.
 *
 * Business dates (order day, delivery day, plan day) are plain calendar dates
 * in the cafe's time zone, written as ISO strings "YYYY-MM-DD". All arithmetic
 * is done on UTC midnight, which is safe for date-only values (no DST jumps).
 */

export type IsoDate = string; // "YYYY-MM-DD"
/** ISO weekday: 1 = Monday … 7 = Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toUtc(date: IsoDate): number {
  if (!DATE_RE.test(date)) throw new Error(`Invalid date: ${date}`);
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromUtc(toUtc(date) + days * 86_400_000);
}

export function diffDays(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

export function weekdayOf(date: IsoDate): Weekday {
  const js = new Date(toUtc(date)).getUTCDay(); // 0 = Sunday
  return (js === 0 ? 7 : js) as Weekday;
}

/** Inclusive start, exclusive end. */
export function daysBetween(start: IsoDate, endExclusive: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = start; d < endExclusive; d = addDays(d, 1)) out.push(d);
  return out;
}

export interface LocalDateTime {
  date: IsoDate;
  /** "HH:MM", 24h */
  time: string;
}

/**
 * Converts an instant to the wall-clock date and time in a time zone
 * (e.g. "Europe/Amsterdam"). Uses Intl, so it works in browsers, Node and Deno
 * and respects daylight saving time.
 */
export function toLocalDateTime(instant: Date, timeZone: string): LocalDateTime {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
}

/** Normalises "H:MM", "HH:MM" or "HH:MM:SS" (Postgres time) to "HH:MM". */
export function normaliseTime(time: string): string {
  const [h, m] = time.split(':');
  return `${h.padStart(2, '0')}:${(m ?? '00').padStart(2, '0')}`;
}
