import { toLocalDateTime } from '@domain'
import { Package, Truck } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { navItems } from '@/app/navigation'
import { QueryState } from '@/components/common/QueryState'
import { StatusBadge } from '@/components/common/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount } from '@/features/auth/useAuth'
import { formatLongDate, formatRelative, formatShortDate } from '@/lib/format'
import { useCatalogueCounts, useOrdersDueToday, useRecentActivity, useUpcomingDeliveries } from './api'

function Stat({ label, value, icon }: { label: string; value: ReactNode; icon: ReactNode }) {
  return (
    <Card className="gap-2 py-4">
      <CardContent className="flex items-center justify-between px-4">
        <div>
          <div className="text-2xl font-semibold tabular">{value}</div>
          <div className="text-xs text-muted-foreground">{label}</div>
        </div>
        <div className="text-muted-foreground">{icon}</div>
      </CardContent>
    </Card>
  )
}

export function DashboardPage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const { cafeId, timezone, role } = membership
  const [today] = useState(() => toLocalDateTime(new Date(), timezone).date)

  const counts = useCatalogueCounts(cafeId)
  const dueToday = useOrdersDueToday(cafeId, timezone)
  const upcoming = useUpcomingDeliveries(cafeId, timezone)
  const canSeeActivity = hasAtLeast(role, 'manager')
  const activity = useRecentActivity(cafeId, canSeeActivity)
  const quickActions = navItems.filter((i) => i.quickAction && hasAtLeast(role, i.minRole))

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('dashboard.title')}</h1>
        <p className="text-sm text-muted-foreground">
          {t('dashboard.today')}: {formatLongDate(today)}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t('dashboard.products')} value={counts.data?.products ?? '—'} icon={<Package className="size-5" />} />
        <Stat label={t('dashboard.suppliers')} value={counts.data?.suppliers ?? '—'} icon={<Truck className="size-5" />} />
      </div>

      {quickActions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {quickActions.map(({ to, labelKey, icon: Icon }) => (
            <Button key={to} asChild variant="outline" size="sm">
              <Link to={to}>
                <Icon className="size-4" /> {t(labelKey)}
              </Link>
            </Button>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('dashboard.ordersToday')}</CardTitle>
          </CardHeader>
          <CardContent>
            <QueryState query={dueToday}>
              {(rows) =>
                rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('dashboard.ordersTodayEmpty')}</p>
                ) : (
                  <ul className="divide-y">
                    {rows.map((r) => (
                      <li key={`${r.supplierId}-${r.deliveryDate}`} className="flex items-center justify-between gap-3 py-2">
                        <div>
                          <div className="text-sm font-medium">{r.supplierName}</div>
                          <div className="text-xs text-muted-foreground">
                            {t('dashboard.deliveryOn', { date: formatShortDate(r.deliveryDate) })}
                          </div>
                        </div>
                        <div className="text-right text-xs">
                          {r.existingOrder ? (
                            <span className="text-success">
                              {t('dashboard.orderCreated', {
                                number: r.existingOrder.number,
                                status: t(`status.${r.existingOrder.status}`),
                              })}
                            </span>
                          ) : r.cutoffPassed ? (
                            <span className="text-destructive">{t('dashboard.cutoffPassed')}</span>
                          ) : (
                            <span className="rounded bg-accent/40 px-2 py-0.5 font-medium">
                              {t('dashboard.orderBy', { time: r.cutoffTime })}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              }
            </QueryState>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('dashboard.upcoming')}</CardTitle>
          </CardHeader>
          <CardContent>
            <QueryState query={upcoming}>
              {(rows) =>
                rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('dashboard.upcomingEmpty')}</p>
                ) : (
                  <ul className="divide-y">
                    {rows.map((o) => (
                      <li key={o.id} className="flex items-center justify-between gap-3 py-2">
                        <div>
                          <div className="text-sm font-medium">{o.supplierName}</div>
                          <div className="text-xs text-muted-foreground">
                            {o.number} · {formatShortDate(o.expectedDate)}
                          </div>
                        </div>
                        <StatusBadge status={o.status} />
                      </li>
                    ))}
                  </ul>
                )
              }
            </QueryState>
          </CardContent>
        </Card>

        {canSeeActivity && (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">{t('dashboard.activity')}</CardTitle>
            </CardHeader>
            <CardContent>
              <QueryState query={activity}>
                {(rows) =>
                  rows.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('dashboard.activityEmpty')}</p>
                  ) : (
                    <ul className="divide-y">
                      {rows.map((a) => (
                        <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                          <span>
                            <span className="font-medium">{a.actorName || t('common.system')}</span>{' '}
                            {t(`activity.${a.action}`)}{' '}
                            {t(`activity.entities.${a.entityType}`, { defaultValue: a.entityType })}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(a.createdAt)}</span>
                        </li>
                      ))}
                    </ul>
                  )
                }
              </QueryState>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
