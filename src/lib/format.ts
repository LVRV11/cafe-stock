import { format, formatDistanceToNow, parseISO } from 'date-fns'

/** "Tue 15 Dec" for a business date "YYYY-MM-DD". */
export function formatShortDate(date: string): string {
  return format(parseISO(date), 'EEE d MMM')
}

/** "Tuesday, 15 December 2026" */
export function formatLongDate(date: string): string {
  return format(parseISO(date), 'EEEE, d MMMM yyyy')
}

export function formatRelative(timestamp: string): string {
  return formatDistanceToNow(new Date(timestamp), { addSuffix: true })
}
