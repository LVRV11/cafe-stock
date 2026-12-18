import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { addDays, type RecSupplier } from '@domain'
import { ConfirmButton } from '@/components/common/ConfirmButton'
import { StatusBadge } from '@/components/common/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorMessage } from '@/lib/errors'
import { formatShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { displayStatus, ShareButtons } from '@/features/orders/OrdersPage'
import { orderText, type OrderLineForText } from '@/features/orders/orderText'
import { useConfirmOrder, useSaveDraft, type ExistingOrder } from './api'

export interface CardList { supplierName: string; deliveryDate: string; lines: OrderLineForText[] }
import { Explanation, fmtQty, Warnings } from './Explanation'

const QTY_RE = /^\d{0,9}([.,]\d{0,3})?$/
function parseQty(raw: string): number | null {
  const s = raw.trim().replace(',', '.')
  if (s === '' || s === '.' || !QTY_RE.test(s)) return null
  return Number(s)
}
const money = (n: number) => `€${n.toFixed(2)}`

export function SupplierOrderCard({ rec, today, cafeId, stockCheckId, existing, isAdmin, onList }: {
  /** Reports the current quantities so the page can build one combined list. */
  onList?: (supplierId: string, list: CardList | null) => void
  rec: RecSupplier
  today: string
  cafeId: string
  stockCheckId: string
  existing: ExistingOrder[]
  isAdmin: boolean
}) {
  const { t } = useTranslation()
  const saveDraft = useSaveDraft(cafeId)
  const confirm = useConfirmOrder(cafeId)
  const draft = existing.find((o) => o.status === 'draft')
  const placed = existing.filter((o) => o.status !== 'draft')

  // Start from the saved draft if there is one, otherwise from the recommendation.
  const [finals, setFinals] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const l of rec.lines) {
      const d = draft?.order_items.find((i) => i.product_id === l.product_id)
      init[l.product_id] = fmtQty(d ? d.final_qty : l.calculation.recommendedQty)
    }
    return init
  })
  const [reasons, setReasons] = useState<Record<string, string>>(() =>
    Object.fromEntries((draft?.order_items ?? []).filter((i) => i.adjust_reason).map((i) => [i.product_id, i.adjust_reason!])))
  const [open, setOpen] = useState<string | null>(null)
  const [savedDraft, setSavedDraft] = useState<{ id: string; number: string; version: number } | null>(null)

  const list: CardList | null = rec.error ? null : {
    supplierName: rec.supplier_name,
    deliveryDate: rec.delivery_date!,
    lines: rec.lines.map((l) => ({
      name: l.product_name, unit: l.unit, packSize: l.calculation.packSize,
      qty: parseQty(finals[l.product_id] ?? '') ?? 0,
    })),
  }
  const listKey = JSON.stringify(list)
  useEffect(() => {
    onList?.(rec.supplier_id, list)
    return () => onList?.(rec.supplier_id, null)
    // listKey captures every change of the list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey, rec.supplier_id, onList])

  if (rec.error === 'no_schedule') {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 py-4 text-sm">
          <span><span className="font-semibold">{rec.supplier_name}</span> · <span className="text-muted-foreground">{t('calc.noSchedule')}</span></span>
          {isAdmin && <Button asChild size="sm" variant="outline"><Link to={`/suppliers/${rec.supplier_id}`}>{t('calc.setSchedule')}</Link></Button>}
        </CardContent>
      </Card>
    )
  }

  const invalid = rec.lines.some((l) => parseQty(finals[l.product_id] ?? '') === null)
  const total = rec.lines.reduce((sum, l) => {
    const q = parseQty(finals[l.product_id] ?? '') ?? 0
    return sum + (l.price_per_pack ?? 0) * (q / l.calculation.packSize)
  }, 0)
  const hasPrices = rec.lines.some((l) => l.price_per_pack !== null)
  const anyQty = rec.lines.some((l) => (parseQty(finals[l.product_id] ?? '') ?? 0) > 0)
  const belowMin = rec.min_order_amount != null && total > 0 && total < rec.min_order_amount
  const orderToday = rec.order_date === today
  const busy = saveDraft.isPending || confirm.isPending

  const lines = () => rec.lines.map((l) => {
    const final = parseQty(finals[l.product_id] ?? '') ?? 0
    const changed = final !== l.calculation.recommendedQty
    return {
      product_id: l.product_id,
      recommended_qty: l.calculation.recommendedQty,
      final_qty: final,
      adjust_reason: changed ? (reasons[l.product_id]?.trim() || null) : null,
      calc_explanation: l.calculation,
    }
  })

  const doSave = async () => {
    const order = await saveDraft.mutateAsync({
      supplierId: rec.supplier_id, orderDate: rec.order_date!, deliveryDate: rec.delivery_date!,
      stockCheckId, lines: lines(),
    })
    setSavedDraft(order)
    return order
  }

  const onSave = async () => {
    try {
      const o = await doSave()
      toast.success(t('calc.draftSaved', { number: o.number }))
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const onConfirm = async () => {
    try {
      const o = await doSave()
      const c = await confirm.mutateAsync({ id: o.id, version: o.version })
      toast.success(t('calc.confirmed', { number: c.number }))
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const draftNumber = savedDraft?.number ?? draft?.number

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="gap-1 border-b bg-muted/30 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{rec.supplier_name}</h2>
          <span className={cn('rounded px-2 py-0.5 text-xs font-medium', orderToday ? 'bg-accent/50' : 'bg-muted text-muted-foreground')}>
            {orderToday
              ? t('calc.orderTodayBy', { time: rec.cutoff_time })
              : t('calc.nextOrder', { date: formatShortDate(rec.order_date!), time: rec.cutoff_time })}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          {t('calc.delivery', {
            date: formatShortDate(rec.delivery_date!),
            until: formatShortDate(addDays(rec.next_delivery_date!, -1)),
          })}
        </p>
        {placed.map((o) => (
          <p key={o.id} className="flex items-center gap-2 text-sm">
            <StatusBadge status={displayStatus(o, today)} /> {t('calc.alreadyOrdered', { number: o.number, date: formatShortDate(o.expected_delivery_date) })}
          </p>
        ))}
        {draftNumber && <p className="text-sm text-muted-foreground">{t('calc.draftExists', { number: draftNumber })}</p>}
      </CardHeader>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-40">{t('products.name')}</TableHead>
              <TableHead className="text-right">{t('calc.stock')}</TableHead>
              <TableHead className="hidden text-right sm:table-cell">{t('calc.atDelivery')}</TableHead>
              <TableHead className="hidden text-right sm:table-cell">{t('calc.need')}</TableHead>
              <TableHead className="text-right">{t('calc.recommended')}</TableHead>
              <TableHead className="w-32 text-right">{t('calc.final')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rec.lines.map((l) => {
              const c = l.calculation
              const raw = finals[l.product_id] ?? ''
              const final = parseQty(raw)
              const changed = final !== null && final !== c.recommendedQty
              const isOpen = open === l.product_id
              const u = t(`units.${l.unit}`)
              return (
                <Fragment key={l.product_id}>
                  <TableRow className={cn(c.recommendedQty === 0 && !changed && 'text-muted-foreground')}>
                    <TableCell>
                      <button type="button" className="flex items-center gap-1 text-left hover:text-primary"
                        aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : l.product_id)}>
                        {isOpen ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
                        <span>{l.product_name}</span>
                        {c.warnings.length > 0 && <AlertTriangle className="size-4 shrink-0 text-destructive" aria-label={t('calc.hasWarnings')} />}
                      </button>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmtQty(c.stockAtCheck)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{fmtQty(c.expectedStockAtDelivery)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{fmtQty(c.windowNeed + c.safetyStock)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      <span className="font-medium">{fmtQty(c.recommendedQty)}</span> <span className="text-xs">{u}</span>
                      {c.packs > 0 && <div className="text-xs text-muted-foreground">{t('calc.packsOf', { packs: c.packs, pack: fmtQty(c.packSize) })}</div>}
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        inputMode="decimal"
                        aria-label={`${l.product_name} ${t('calc.final')}`}
                        aria-invalid={final === null}
                        className={cn('ml-auto h-8 w-24 text-right tabular-nums', changed && 'border-accent bg-accent/20')}
                        value={raw}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setFinals((f) => ({ ...f, [l.product_id]: e.target.value }))}
                      />
                    </TableCell>
                  </TableRow>
                  {changed && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={6} className="pt-0">
                        <Input
                          className="ml-auto h-8 max-w-md text-sm"
                          placeholder={t('calc.reasonPlaceholder')}
                          maxLength={200}
                          value={reasons[l.product_id] ?? ''}
                          onChange={(e) => setReasons((r) => ({ ...r, [l.product_id]: e.target.value }))}
                        />
                      </TableCell>
                    </TableRow>
                  )}
                  {isOpen && (
                    <TableRow className="bg-muted/20 hover:bg-muted/20">
                      <TableCell colSpan={6} className="whitespace-normal">
                        <div className="max-w-xl"><Explanation calc={c} unit={l.unit} /></div>
                      </TableCell>
                    </TableRow>
                  )}
                  {!isOpen && c.warnings.length > 0 && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={6} className="pt-0 whitespace-normal"><Warnings calc={c} unit={l.unit} /></TableCell>
                    </TableRow>
                  )}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
        <div className="text-sm">
          {hasPrices && <span className="font-medium">{t('calc.total', { total: money(total) })}</span>}
          {belowMin && <span className="ml-2 text-destructive">{t('calc.belowMin', { min: money(rec.min_order_amount!) })}</span>}
          {invalid && <span className="ml-2 text-destructive">{t('calc.invalid')}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          {list && <ShareButtons text={orderText(list)} disabled={invalid || !anyQty} />}
          <Button variant="outline" disabled={busy || invalid} onClick={() => void onSave()}>
            {saveDraft.isPending && !confirm.isPending ? t('common.saving') : t('calc.saveDraft')}
          </Button>
          <ConfirmButton
            trigger={<Button disabled={busy || invalid || !anyQty}>{t('calc.confirm')}</Button>}
            title={t('calc.confirmTitle', { supplier: rec.supplier_name })}
            description={t('calc.confirmText', { date: formatShortDate(rec.delivery_date!) })}
            confirmLabel={t('calc.confirm')}
            onConfirm={() => void onConfirm()}
          />
        </div>
      </div>
    </Card>
  )
}
