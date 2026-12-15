import type { TFunction } from 'i18next'
import { deliveryWeekdayOf, type ScheduleSlotRow } from '@/features/catalogue/types'

export function shortDay(t: TFunction, wd: number) {
  return t(`weekdaysShort.${wd}`)
}

/** "Mon → Tue · Wed → Thu" */
export function scheduleSummary(t: TFunction, slots: ScheduleSlotRow[]): string {
  if (slots.length === 0) return t('suppliers.noSchedule')
  return [...slots]
    .sort((a, b) => a.order_weekday - b.order_weekday)
    .map((s) => {
      const next = s.lead_days >= 7 ? ` (${t('suppliers.nextWeek')})` : ''
      return `${shortDay(t, s.order_weekday)} → ${shortDay(t, deliveryWeekdayOf(s))}${next}`
    })
    .join(' · ')
}
