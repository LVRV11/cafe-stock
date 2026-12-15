import { ChevronLeft, ChevronRight, Copy, Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { addDays, toLocalDateTime, weekdayOf } from '@domain'
import { ConfirmButton } from '@/components/common/ConfirmButton'
import { Field } from '@/components/common/Field'
import { NativeSelect } from '@/components/common/NativeSelect'
import { QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Product } from '@/features/catalogue/types'
import { errorMessage } from '@/lib/errors'
import { formatShortDate } from '@/lib/format'
import { cellKey, useOverrideMutations, usePlanOverrides, useWeeklyPlan } from './api'

const mondayOf = (date: string) => addDays(date, -(weekdayOf(date) - 1))
const fmt = (n: number) => String(Number(n.toFixed(3)))

export function PlanChangesTab({ cafeId, timezone, isAdmin, products }: {
  cafeId: string
  timezone: string
  isAdmin: boolean
  products: Product[]
}) {
  const { t } = useTranslation()
  const today = toLocalDateTime(new Date(), timezone).date
  const [monday, setMonday] = useState(() => mondayOf(today))
  const sunday = addDays(monday, 6)
  const overrides = usePlanOverrides(cafeId, monday, sunday)
  const plan = useWeeklyPlan(cafeId)
  const { upsert, remove, copyWeek } = useOverrideMutations(cafeId)

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products])

  const [productId, setProductId] = useState('')
  const [date, setDate] = useState(today)
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const onAdd = async (e: FormEvent) => {
    e.preventDefault()
    const n = Number(qty.replace(',', '.'))
    if (!productId) return setFormError(t('plan.pickProduct'))
    if (!date) return setFormError(t('plan.pickDate'))
    if (qty.trim() === '' || !Number.isFinite(n) || n < 0) return setFormError(t('validation.nonNegative'))
    if (date < today) return setFormError(t('plan.pastDate'))
    setFormError(null)
    try {
      await upsert.mutateAsync({ product_id: productId, date, qty: n, note: note.trim() || null })
      toast.success(t('plan.changeSaved'))
      setQty('')
      setNote('')
      setMonday(mondayOf(date))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const onCopy = async () => {
    try {
      const n = await copyWeek.mutateAsync({ fromMonday: monday, toMonday: addDays(monday, 7) })
      toast.success(t('plan.copied', { count: n }))
      setMonday(addDays(monday, 7))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const selected = productById.get(productId)
  const weeklyForSelected = selected && date ? plan.data?.get(cellKey(selected.id, weekdayOf(date))) ?? 0 : null

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label={t('plan.prevWeek')} onClick={() => setMonday(addDays(monday, -7))}>
              <ChevronLeft />
            </Button>
            <CardTitle className="min-w-44 text-center text-base">
              {formatShortDate(monday)} – {formatShortDate(sunday)}
            </CardTitle>
            <Button variant="ghost" size="icon" aria-label={t('plan.nextWeek')} onClick={() => setMonday(addDays(monday, 7))}>
              <ChevronRight />
            </Button>
            {monday !== mondayOf(today) && (
              <Button variant="link" size="sm" onClick={() => setMonday(mondayOf(today))}>{t('plan.thisWeek')}</Button>
            )}
          </div>
          {isAdmin && (
            <ConfirmButton
              trigger={
                <Button variant="outline" size="sm" disabled={!overrides.data?.length || copyWeek.isPending}>
                  <Copy /> {t('plan.copyWeek')}
                </Button>
              }
              title={t('plan.copyWeekTitle')}
              description={t('plan.copyWeekText', { from: formatShortDate(monday), to: formatShortDate(addDays(monday, 7)) })}
              confirmLabel={t('plan.copyWeek')}
              onConfirm={() => void onCopy()}
            />
          )}
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <QueryState query={overrides}>
            {(rows) => rows.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('plan.noChanges')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('plan.date')}</TableHead>
                    <TableHead>{t('products.name')}</TableHead>
                    <TableHead className="text-right">{t('plan.usual')}</TableHead>
                    <TableHead className="text-right">{t('plan.changedTo')}</TableHead>
                    <TableHead>{t('plan.note')}</TableHead>
                    {isAdmin && <TableHead className="w-10" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((o) => {
                    const p = productById.get(o.product_id)
                    const usual = plan.data?.get(cellKey(o.product_id, weekdayOf(o.date))) ?? 0
                    return (
                      <TableRow key={o.id}>
                        <TableCell className="whitespace-nowrap">{formatShortDate(o.date)}</TableCell>
                        <TableCell>
                          {p?.name ?? '—'} {o.is_demo && <Badge variant="outline">{t('common.demo')}</Badge>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{fmt(usual)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {fmt(o.qty)} {p && <span className="text-xs text-muted-foreground">{t(`units.${p.unit}`)}</span>}
                        </TableCell>
                        <TableCell className="max-w-48 truncate text-muted-foreground">{o.note}</TableCell>
                        {isAdmin && (
                          <TableCell>
                            <ConfirmButton
                              trigger={<Button variant="ghost" size="icon" aria-label={t('common.remove')}><Trash2 className="text-destructive" /></Button>}
                              title={t('plan.removeChangeTitle')}
                              description={t('plan.removeChangeText')}
                              confirmLabel={t('common.remove')}
                              onConfirm={() => remove.mutate(o.id, {
                                onSuccess: () => toast.success(t('plan.changeRemoved')),
                                onError: (err) => toast.error(errorMessage(err)),
                              })}
                            />
                          </TableCell>
                        )}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </QueryState>
        </CardContent>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader><CardTitle className="text-base">{t('plan.addChange')}</CardTitle></CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={(e) => void onAdd(e)} noValidate>
              <Field label={t('products.name')} htmlFor="ov-product">
                <NativeSelect id="ov-product" value={productId} onChange={(e) => setProductId(e.target.value)}>
                  <option value="">{t('plan.pickProduct')}</option>
                  {activeProducts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </NativeSelect>
              </Field>
              <Field label={t('plan.date')} htmlFor="ov-date">
                <Input id="ov-date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field
                label={selected ? `${t('plan.changedTo')} (${t(`units.${selected.unit}`)})` : t('plan.changedTo')}
                htmlFor="ov-qty"
                hint={weeklyForSelected !== null ? t('plan.usualHint', { qty: fmt(weeklyForSelected) }) : undefined}
              >
                <Input id="ov-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
              </Field>
              <Field label={t('plan.note')} htmlFor="ov-note">
                <Input id="ov-note" maxLength={200} placeholder={t('plan.notePlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              {formError && <p className="text-sm text-destructive">{formError}</p>}
              <Button type="submit" className="w-full" disabled={upsert.isPending}>
                {upsert.isPending ? t('common.saving') : t('plan.saveChange')}
              </Button>
              <p className="text-xs text-muted-foreground">{t('plan.changeHelp')}</p>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
