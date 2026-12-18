import { CheckCircle2, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { toLocalDateTime, weekdayOf } from '@domain'
import { ConfirmButton } from '@/components/common/ConfirmButton'
import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { useSuppliers } from '@/features/catalogue/api'
import type { Supplier } from '@/features/catalogue/types'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount } from '@/features/auth/useAuth'
import { errorMessage } from '@/lib/errors'
import { formatLongDate } from '@/lib/format'
import { CountList } from './CountList'
import { useStartStockCheck, useStockChecksOn, type StockCheck } from './api'

export function StockCheckPage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const today = toLocalDateTime(new Date(), membership.timezone).date
  const checks = useStockChecksOn(membership.cafeId, today)
  const suppliers = useSuppliers(membership.cafeId)

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('stock.title')} description={formatLongDate(today)} />
      <QueryState query={checks} rows={4}>
        {(list) => {
          const draft = list.find((c) => c.status === 'draft')
          const done = list.find((c) => c.status === 'completed')
          if (draft) return <CountList check={draft} suppliers={suppliers.data ?? []} />
          if (done) return <Completed check={done} />
          return <StartCheck suppliers={suppliers.data ?? []} today={today} />
        }}
      </QueryState>
    </div>
  )
}

function StartCheck({ suppliers, today, onStarted }: { suppliers: Supplier[]; today: string; onStarted?: () => void }) {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const start = useStartStockCheck(membership.cafeId)
  const active = suppliers.filter((s) => s.is_active)
  const wd = weekdayOf(today)
  const orderingToday = useMemo(
    () => new Set(active.filter((s) => s.supplier_order_schedules.some((x) => x.we_order && x.order_weekday === wd)).map((s) => s.id)),
    [active, wd],
  )
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const chosen = selected ?? (orderingToday.size ? orderingToday : new Set(active.map((s) => s.id)))

  const toggle = (id: string) => {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  const onStart = () => {
    const all = chosen.size === active.length
    start.mutate(all ? null : [...chosen], {
      onSuccess: () => onStarted?.(),
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  if (active.length === 0) {
    return <p className="rounded-md border bg-card p-6 text-center text-sm text-muted-foreground">{t('stock.noSuppliers')}</p>
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('stock.startTitle')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('stock.startText')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2 text-sm">
          <Button variant="outline" size="sm" onClick={() => setSelected(new Set(orderingToday))} disabled={!orderingToday.size}>
            {t('stock.pickToday')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setSelected(new Set(active.map((s) => s.id)))}>{t('stock.pickAll')}</Button>
          <Button variant="outline" size="sm" onClick={() => setSelected(new Set())}>{t('stock.pickNone')}</Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {active.map((s) => (
            <label key={s.id} className="flex cursor-pointer items-center gap-3 rounded-md border p-3 hover:bg-muted/50">
              <Checkbox checked={chosen.has(s.id)} onCheckedChange={() => toggle(s.id)} />
              <span className="flex-1 text-sm font-medium">{s.name}</span>
              {orderingToday.has(s.id) && <span className="rounded bg-accent/40 px-1.5 py-0.5 text-xs">{t('stock.ordersToday')}</span>}
            </label>
          ))}
        </div>
        <Button className="w-full sm:w-auto" disabled={chosen.size === 0 || start.isPending} onClick={onStart}>
          {start.isPending ? t('common.loading') : t('stock.start', { count: chosen.size })}
        </Button>
      </CardContent>
    </Card>
  )
}

function Completed({ check }: { check: StockCheck }) {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const start = useStartStockCheck(membership.cafeId)
  const canCalc = hasAtLeast(membership.role, 'manager')
  const time = check.completed_at ? new Date(check.completed_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: membership.timezone }) : ''
  const who = check.completed_by_profile?.full_name || check.completed_by_profile?.email || t('common.someone')
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
        <CheckCircle2 className="size-10 text-success" />
        <p className="text-lg font-semibold">{t('stock.doneTitle')}</p>
        <p className="text-sm text-muted-foreground">{t('stock.doneText', { time, who })}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {canCalc && <Button asChild><Link to="/calculate">{t('nav.calculate')}</Link></Button>}
          <ConfirmButton
            trigger={<Button variant="outline" disabled={start.isPending}>{t('stock.recount')}</Button>}
            title={t('stock.recountTitle')}
            description={t('stock.recountText')}
            confirmLabel={t('stock.recount')}
            onConfirm={() => start.mutate(check.supplier_ids, { onError: (e) => toast.error(errorMessage(e)) })}
          />
        </div>
      </CardContent>
    </Card>
  )
}

export function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
      <Input className="pl-8" placeholder={t('products.search')} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}
