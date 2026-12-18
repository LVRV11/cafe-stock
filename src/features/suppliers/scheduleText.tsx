import type { TFunction } from 'i18next'
import { deliveryWeekdayOf, type ScheduleSlotRow } from '@/features/catalogue/types'

function shortDay(t: TFunction, wd: number) {
  return t(`weekdaysShort.${wd}`)
}

function slotText(t: TFunction, s: ScheduleSlotRow) {
  const next = s.lead_days >= 7 ? ` (${t('suppliers.nextWeek')})` : ''
  return `${shortDay(t, s.order_weekday)} → ${shortDay(t, deliveryWeekdayOf(s))}${next}`
}

/** "Mon → Tue · Wed → Thu"; the days we actually order on are red and bold. */
export function ScheduleSummary({ t, slots }: { t: TFunction; slots: ScheduleSlotRow[] }) {
  if (slots.length === 0) return <>{t('suppliers.noSchedule')}</>
  const sorted = [...slots].sort((a, b) => a.order_weekday - b.order_weekday)
  return (
    <>
      {sorted.map((s, i) => (
        <span key={`${s.order_weekday}-${s.lead_days}`}>
          {i > 0 && ' · '}
          <span
            className={s.we_order ? 'font-bold text-red-700' : 'text-muted-foreground'}
            title={s.we_order ? t('suppliers.weOrder') : undefined}
          >
            {slotText(t, s)}
          </span>
        </span>
      ))}
    </>
  )
}
