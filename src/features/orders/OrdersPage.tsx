import { CalendarClock, ChevronDown, ChevronRight, Copy, Share2, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { toLocalDateTime } from '@domain'
import { NativeSelect } from '@/components/common/NativeSelect'
import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { StatusBadge } from '@/components/common/StatusBadge'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount } from '@/features/auth/useAuth'
import { errorMessage } from '@/lib/errors'
import { formatShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useOrderActions, useOrders, type OrderRow } from './api'
import { copyText, lineText, orderText, ordersText, shareText } from './orderText'

/** Receipts are not recorded: a confirmed order counts as delivered on its date. */
export function displayStatus(o: { status: string; expected_delivery_date: string }, today: string): string {
  if (o.status === 'draft' || o.status === 'cancelled') return o.status
  if (o.expected_delivery_date < today) return 'delivered'
  if (o.expected_delivery_date === today) return 'arriving_today'
  return 'ordered'
}

const asText = (o: OrderRow) => ({ supplierName: o.supplier_name, deliveryDate: o.expected_delivery_date, number: o.number, lines: o.lines })

/** Copy and Share buttons for a ready-made order text. */
export function ShareButtons({ text, disabled }: { text: string; disabled?: boolean }) {
  const { t } = useTranslation()
  return (
    <>
      <Button size="sm" variant="outline" disabled={disabled}
        onClick={() => void copyText(text).then((ok) => ok ? toast.success(t('orders.copied')) : toast.error(t('orders.copyFailed')))}>
        <Copy /> {t('orders.copy')}
      </Button>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => void shareText(text)}>
        <Share2 /> {t('orders.share')}
      </Button>
    </>
  )
}

export function OrdersPage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const today = toLocalDateTime(new Date(), membership.timezone).date
  const [view, setView] = useState<'upcoming' | 'history'>('upcoming')
  const [supplier, setSupplier] = useState('')
  const orders = useOrders(membership.cafeId, view, today)

  const suppliers = useMemo(
    () => [...new Map((orders.data ?? []).map((o) => [o.supplier_id, o.supplier_name])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    [orders.data],
  )
  const rows = (orders.data ?? []).filter((o) => !supplier || o.supplier_id === supplier)

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={t('orders.title')} description={t('orders.description')} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Tabs value={view} onValueChange={(v) => { setView(v as 'upcoming' | 'history'); setSupplier('') }}>
          <TabsList>
            <TabsTrigger value="upcoming">{t('orders.upcoming')}</TabsTrigger>
            <TabsTrigger value="history">{t('orders.history')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap gap-2">
        {view === 'upcoming' && rows.length > 0 && (
          <ShareButtons text={ordersText(rows.filter((o) => o.status !== 'cancelled').map(asText), t('orders.summaryTitle'))} />
        )}
        <NativeSelect className="w-56" aria-label={t('products.supplier')} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
          <option value="">{t('products.allSuppliers')}</option>
          {suppliers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </NativeSelect>
        </div>
      </div>
      <QueryState query={orders} rows={6}>
        {() => rows.length === 0 ? (
          <p className="rounded-md border bg-card p-8 text-center text-sm text-muted-foreground">
            {view === 'upcoming' ? t('orders.emptyUpcoming') : t('orders.emptyHistory')}
          </p>
        ) : (
          <Card className="gap-0 divide-y overflow-hidden p-0">
            {rows.map((o) => <OrderItem key={o.id} order={o} today={today} />)}
          </Card>
        )}
      </QueryState>
    </div>
  )
}

function OrderItem({ order: o, today }: { order: OrderRow; today: string }) {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const isAdmin = hasAtLeast(membership.role, 'admin')
  const isManager = hasAtLeast(membership.role, 'manager')
  const { confirm, cancel, moveDate } = useOrderActions(membership.cafeId)
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<'cancel' | 'move' | null>(null)
  const [reason, setReason] = useState('')
  const [date, setDate] = useState(o.expected_delivery_date)

  const status = displayStatus(o, today)
  const active = o.status !== 'cancelled'
  const canEdit = active && (isAdmin || (isManager && o.status === 'draft'))
  const ordered = o.lines.filter((l) => l.qty > 0)
  const total = ordered.reduce((s, l) => s + (l.price ?? 0) * (l.qty / l.packSize), 0)
  const hasPrices = ordered.some((l) => l.price !== null)

  const run = (p: Promise<unknown>, ok: string) => p.then(() => { toast.success(ok); setDialog(null) }, (e) => toast.error(errorMessage(e)))

  return (
    <div>
      <button type="button" className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-muted/40"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
        <span className="min-w-40 flex-1">
          <span className="font-medium">{o.supplier_name}</span>
          <span className="block text-xs text-muted-foreground">{o.number} · {t('orders.orderedOn', { date: formatShortDate(o.order_date) })}</span>
        </span>
        <span className="text-sm">{t('orders.deliveryOn', { date: formatShortDate(o.expected_delivery_date) })}</span>
        <span className="w-24 text-right text-sm text-muted-foreground">{t('orders.lines', { count: ordered.length })}</span>
        <span className="w-32 text-right"><StatusBadge status={status} /></span>
      </button>
      {open && (
        <div className="space-y-3 bg-muted/20 px-4 pb-4 pt-1 sm:pl-10">
          {o.cancel_reason && <p className="text-sm text-destructive">{t('orders.cancelReason', { reason: o.cancel_reason })}</p>}
          <ul className="space-y-1 text-sm">
            {ordered.map((l) => (
              <li key={l.product_id} className="flex flex-wrap justify-between gap-x-4">
                <span>{lineText(l)}</span>
                {l.qty !== l.recommended && (
                  <span className="text-xs text-muted-foreground">
                    {t('orders.changedFrom', { qty: String(Number(l.recommended.toFixed(3))) })}{l.reason ? ` · ${l.reason}` : ''}
                  </span>
                )}
              </li>
            ))}
            {ordered.length === 0 && <li className="text-muted-foreground">{t('orders.noLines')}</li>}
          </ul>
          {hasPrices && <p className="text-sm font-medium">{t('calc.total', { total: `€${total.toFixed(2)}` })}</p>}
          <div className="flex flex-wrap gap-2">
            <ShareButtons text={orderText(asText(o))} disabled={!ordered.length} />
            {o.status === 'draft' && isManager && (
              <Button size="sm" disabled={confirm.isPending || !ordered.length}
                onClick={() => void run(confirm.mutateAsync({ id: o.id, version: o.version }), t('calc.confirmed', { number: o.number }))}>
                {t('calc.confirm')}
              </Button>
            )}
            {canEdit && (
              <Button size="sm" variant="outline" onClick={() => { setDate(o.expected_delivery_date); setDialog('move') }}>
                <CalendarClock /> {t('orders.moveDate')}
              </Button>
            )}
            {canEdit && (
              <Button size="sm" variant="outline" className="text-destructive" onClick={() => { setReason(''); setDialog('cancel') }}>
                <XCircle /> {o.status === 'draft' ? t('orders.deleteDraft') : t('orders.cancel')}
              </Button>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={dialog !== null} onOpenChange={(v) => !v && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog === 'move' ? t('orders.moveTitle') : t('orders.cancelTitle', { number: o.number })}</AlertDialogTitle>
            <AlertDialogDescription>{dialog === 'move' ? t('orders.moveText') : t('orders.cancelText')}</AlertDialogDescription>
          </AlertDialogHeader>
          {dialog === 'move'
            ? <Input type="date" min={o.order_date} value={date} onChange={(e) => setDate(e.target.value)} aria-label={t('plan.date')} />
            : <Input autoFocus placeholder={t('orders.reasonPlaceholder')} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />}
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.back')}</AlertDialogCancel>
            <AlertDialogAction
              className={cn(dialog === 'cancel' && 'bg-destructive text-white hover:bg-destructive/90')}
              disabled={dialog === 'move' ? !date || date < o.order_date || moveDate.isPending : !reason.trim() || cancel.isPending}
              onClick={(e) => {
                e.preventDefault()
                if (dialog === 'move') void run(moveDate.mutateAsync({ id: o.id, version: o.version, date }), t('orders.moved'))
                else void run(cancel.mutateAsync({ id: o.id, version: o.version, reason: reason.trim() }), t('orders.cancelled'))
              }}
            >
              {dialog === 'move' ? t('common.save') : o.status === 'draft' ? t('orders.deleteDraft') : t('orders.cancel')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
