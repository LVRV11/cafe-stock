import { useTranslation } from 'react-i18next'
import { addDays, type CalculationResult } from '@domain'
import { formatShortDate } from '@/lib/format'

export const fmtQty = (n: number) => String(Number(n.toFixed(3)))

/** Step-by-step explanation of one recommendation, in plain words. */
export function Explanation({ calc, unit }: { calc: CalculationResult; unit: string }) {
  const { t } = useTranslation()
  const u = t(`units.${unit}`)
  const q = (n: number) => `${fmtQty(n)} ${u}`
  const days = (list: { date: string }[]) =>
    list.length === 0 ? '' : list.length === 1 ? formatShortDate(list[0].date)
      : `${formatShortDate(list[0].date)} – ${formatShortDate(list[list.length - 1].date)}`

  const steps: [string, string][] = [[t('calc.ex.stockNow'), q(calc.stockAtCheck)]]
  if (calc.daysBeforeDelivery.length)
    steps.push([t('calc.ex.useBefore', { days: days(calc.daysBeforeDelivery) }), `− ${q(calc.consumptionBeforeDelivery)}`])
  if (calc.incomingBeforeDelivery > 0) steps.push([t('calc.ex.incomingBefore'), `+ ${q(calc.incomingBeforeDelivery)}`])
  steps.push([t('calc.ex.leftAtDelivery', { date: formatShortDate(calc.windowStart) }), q(calc.expectedStockAtDelivery)])
  steps.push([
    t('calc.ex.need', { from: formatShortDate(calc.windowStart), to: formatShortDate(addDays(calc.windowEndExclusive, -1)) }),
    q(calc.windowNeed),
  ])
  if (calc.safetyStock > 0) steps.push([t('calc.ex.safety'), `+ ${q(calc.safetyStock)}`])
  if (calc.incomingInWindow > 0) steps.push([t('calc.ex.incomingWindow'), `− ${q(calc.incomingInWindow)}`])
  steps.push([t('calc.ex.netNeed'), q(calc.netNeed)])
  if (calc.afterMinOrder > calc.netNeed) steps.push([t('calc.ex.minOrder'), q(calc.afterMinOrder)])
  if (calc.recommendedQty > 0)
    steps.push([t('calc.ex.packs', { packs: calc.packs, pack: fmtQty(calc.packSize) }), q(calc.recommendedQty)])

  return (
    <div className="space-y-2 text-sm">
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
        {steps.map(([k, v], i) => (
          <div key={i} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {calc.windowDays.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('calc.ex.plan')}: {calc.windowDays.map((d) => `${formatShortDate(d.date).split(' ')[0]} ${fmtQty(d.planned)}`).join(' · ')}
        </p>
      )}
      <Warnings calc={calc} unit={unit} />
    </div>
  )
}

export function Warnings({ calc, unit }: { calc: CalculationResult; unit: string }) {
  const { t } = useTranslation()
  if (!calc.warnings.length) return null
  return (
    <ul className="space-y-1">
      {calc.warnings.map((w, i) => (
        <li key={i} className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
          {w.code === 'shortage_before_delivery'
            ? t('calc.warn.shortage', { qty: fmtQty(w.qty), unit: t(`units.${unit}`) })
            : t('calc.warn.overdue', { number: w.orderNumber ?? '', date: formatShortDate(w.expectedDate), qty: fmtQty(w.qty) })}
        </li>
      ))}
    </ul>
  )
}
