import { RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toLocalDateTime } from '@domain'
import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount } from '@/features/auth/useAuth'
import { useStockChecksOn } from '@/features/stock/api'
import { useCalculation } from './api'
import { ShareButtons } from '@/features/orders/OrdersPage'
import { ordersText } from '@/features/orders/orderText'
import { SupplierOrderCard, type CardList } from './SupplierOrderCard'

export function CalculatePage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const today = toLocalDateTime(new Date(), membership.timezone).date
  const checks = useStockChecksOn(membership.cafeId, today)
  const done = checks.data?.find((c) => c.status === 'completed')
  const draft = checks.data?.find((c) => c.status === 'draft')
  const calc = useCalculation(membership.cafeId, membership.timezone,
    done ? { id: done.id, completed_at: done.completed_at! } : undefined)
  const [tab, setTab] = useState<'today' | 'all' | null>(null)
  const [lists, setLists] = useState<Record<string, CardList>>({})
  const onList = useCallback((id: string, list: CardList | null) => {
    setLists((m) => {
      if (!list) { const n = { ...m }; delete n[id]; return n }
      return JSON.stringify(m[id]) === JSON.stringify(list) ? m : { ...m, [id]: list }
    })
  }, [])

  const time = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: membership.timezone })

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t('calc.title')}
        description={calc.data ? t('calc.basedOn', {
          time: done?.completed_at ? time(new Date(done.completed_at)) : '',
          at: time(calc.data.calculatedAt),
        }) : t('calc.description')}
        actions={done && (
          <Button variant="outline" onClick={() => void calc.refetch()} disabled={calc.isFetching}>
            <RefreshCw className={calc.isFetching ? 'animate-spin' : undefined} /> {t('calc.recalculate')}
          </Button>
        )}
      />
      <QueryState query={checks} rows={3}>
        {() => !done ? (
          <div className="rounded-md border bg-card p-8 text-center">
            <p className="font-medium">{t('calc.needCheck')}</p>
            <p className="mt-1 text-sm text-muted-foreground">{draft ? t('calc.needCheckDraft') : t('calc.needCheckText')}</p>
            <Button asChild className="mt-4"><Link to="/stock-check">{draft ? t('calc.continueCheck') : t('nav.stockCheck')}</Link></Button>
          </div>
        ) : (
          <QueryState query={calc} rows={8}>
            {(data) => {
              const dueToday = data.suppliers.filter((s) => s.order_date === data.today)
              const active = tab ?? (dueToday.length ? 'today' : 'all')
              const shown = active === 'today' ? dueToday : data.suppliers
              return (
                <div className="space-y-4">
                  {draft && <p className="rounded-md bg-accent/30 px-3 py-2 text-sm">{t('calc.newerDraft')} <Link className="underline" to="/stock-check">{t('calc.continueCheck')}</Link></p>}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Tabs value={active} onValueChange={(v) => setTab(v as 'today' | 'all')}>
                      <TabsList>
                        <TabsTrigger value="today">{t('calc.tabToday', { count: dueToday.length })}</TabsTrigger>
                        <TabsTrigger value="all">{t('calc.tabAll', { count: data.suppliers.length })}</TabsTrigger>
                      </TabsList>
                    </Tabs>
                    {(() => {
                      const parts = shown.map((r) => lists[r.supplier_id]).filter((l): l is CardList => !!l && l.lines.some((x) => x.qty > 0))
                      return (
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-muted-foreground">{t('calc.fullList', { count: parts.length })}</span>
                          <ShareButtons text={ordersText(parts, t('orders.summaryTitle'))} disabled={!parts.length} />
                        </div>
                      )
                    })()}
                  </div>
                  {shown.length === 0 && (
                    <p className="rounded-md border bg-card p-6 text-center text-sm text-muted-foreground">
                      {active === 'today' ? t('calc.noneToday') : t('calc.none')}
                    </p>
                  )}
                  {shown.map((rec) => (
                    <SupplierOrderCard
                      // Re-mount when the numbers change so inputs start from the new recommendation.
                      key={`${rec.supplier_id}:${rec.delivery_date}:${data.calculatedAt.getTime()}`}
                      rec={rec}
                      onList={onList}
                      today={data.today}
                      cafeId={membership.cafeId}
                      stockCheckId={done.id}
                      isAdmin={hasAtLeast(membership.role, 'admin')}
                      existing={data.orders.filter((o) => o.supplier_id === rec.supplier_id && o.expected_delivery_date === rec.delivery_date)}
                    />
                  ))}
                </div>
              )
            }}
          </QueryState>
        )}
      </QueryState>
    </div>
  )
}
