import { Search } from 'lucide-react'
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useBlocker } from 'react-router'
import { toast } from 'sonner'
import type { Weekday } from '@domain'
import { NativeSelect } from '@/components/common/NativeSelect'
import { QueryState } from '@/components/common/QueryState'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Category, Product, Supplier } from '@/features/catalogue/types'
import { WEEKDAYS } from '@/features/catalogue/types'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { cellKey, useSaveWeeklyPlan, useWeeklyPlan, type PlanSaveItem } from './api'

const QTY_RE = /^\d{0,9}([.,]\d{0,3})?$/

function parseQty(raw: string): number | null {
  const s = raw.trim().replace(',', '.')
  if (s === '') return 0
  if (!QTY_RE.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? n : null
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3))))

export function WeeklyPlanTab({ cafeId, isAdmin, products, suppliers, categories }: {
  cafeId: string
  isAdmin: boolean
  products: Product[]
  suppliers: Supplier[]
  categories: Category[]
}) {
  const { t } = useTranslation()
  const plan = useWeeklyPlan(cafeId)
  const save = useSaveWeeklyPlan(cafeId)
  const [search, setSearch] = useState('')
  const [supplier, setSupplier] = useState('')
  const [category, setCategory] = useState('')
  /** Edited cells: key -> raw text the user typed. */
  const [edits, setEdits] = useState<Map<string, string>>(new Map())
  /** Plan values at the moment the user started editing each cell. */
  const [loaded, setLoaded] = useState<Map<string, number>>(new Map())

  const supplierName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers])
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products
      .filter((p) => p.is_active)
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .filter((p) => !supplier || p.supplier_id === supplier)
      .filter((p) => !category || (category === 'none' ? !p.category_id : p.category_id === category))
  }, [products, search, supplier, category])

  const current = (key: string) => plan.data?.get(key) ?? 0
  const invalid = [...edits.values()].some((v) => parseQty(v) === null)
  const changed = [...edits.entries()].filter(([k, v]) => parseQty(v) !== null && parseQty(v) !== (loaded.get(k) ?? current(k)))
  const dirty = changed.length > 0

  // Warn before leaving with unsaved changes (in-app navigation and tab close).
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const setCell = (key: string, value: string) => {
    if (!loaded.has(key)) setLoaded((m) => new Map(m).set(key, current(key)))
    setEdits((m) => new Map(m).set(key, value))
  }

  // Enter / arrows move between cells like a spreadsheet.
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    const moves: Record<string, [number, number]> = {
      Enter: e.shiftKey ? [-1, 0] : [1, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0],
    }
    const input = e.currentTarget
    if (e.key === 'ArrowRight' && input.selectionStart === input.value.length) moves.ArrowRight = [0, 1]
    if (e.key === 'ArrowLeft' && input.selectionStart === 0) moves.ArrowLeft = [0, -1]
    const m = moves[e.key]
    if (!m) return
    const next = document.querySelector<HTMLInputElement>(`[data-cell="${row + m[0]}:${col + m[1]}"]`)
    if (next) {
      e.preventDefault()
      next.focus()
      next.select()
    }
  }

  const onSave = async () => {
    const items: PlanSaveItem[] = changed.map(([k, v]) => {
      const [product_id, wd] = k.split(':')
      return { product_id, weekday: Number(wd) as Weekday, qty: parseQty(v)!, loaded_qty: loaded.get(k) ?? 0 }
    })
    try {
      const res = await save.mutateAsync(items)
      setEdits(new Map())
      setLoaded(new Map())
      if (res.conflicts.length) {
        toast.warning(t('plan.conflicts', { count: res.conflicts.length }), { duration: 10000 })
      } else {
        toast.success(t('plan.saved', { count: res.saved }))
      }
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const discard = () => { setEdits(new Map()); setLoaded(new Map()) }

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-[1fr_200px_200px]">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder={t('products.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <NativeSelect aria-label={t('products.supplier')} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
          <option value="">{t('products.allSuppliers')}</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </NativeSelect>
        <NativeSelect aria-label={t('products.category')} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t('products.allCategories')}</option>
          <option value="none">{t('products.noCategory')}</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </NativeSelect>
      </div>

      {isAdmin && (
        <div className="sticky top-14 z-10 lg:top-0 flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 shadow-xs">
          <p className="text-sm text-muted-foreground">
            {invalid ? <span className="text-destructive">{t('plan.invalidCells')}</span>
              : dirty ? t('plan.unsaved', { count: changed.length }) : t('plan.hint')}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={!edits.size || save.isPending} onClick={discard}>{t('plan.discard')}</Button>
            <Button size="sm" disabled={!dirty || invalid || save.isPending} onClick={() => void onSave()}>
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </div>
      )}

      <Card className="overflow-x-auto p-0">
        <QueryState query={plan} rows={8}>
          {() => rows.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{t('plan.noProducts')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="sticky left-0 z-[1] min-w-36 bg-card sm:min-w-48">{t('products.name')}</TableHead>
                  {WEEKDAYS.map((d) => <TableHead key={d} className="w-20 text-center">{t(`weekdaysShort.${d}`)}</TableHead>)}
                  <TableHead className="w-20 text-right">{t('plan.weekTotal')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p, r) => {
                  let total = 0
                  const cells = WEEKDAYS.map((d, c) => {
                    const k = cellKey(p.id, d)
                    const raw = edits.get(k)
                    const val = raw !== undefined ? parseQty(raw) : current(k)
                    total += val ?? 0
                    const isChanged = raw !== undefined && val !== (loaded.get(k) ?? current(k))
                    return (
                      <TableCell key={d} className="p-1">
                        {isAdmin ? (
                          <Input
                            data-cell={`${r}:${c}`}
                            inputMode="decimal"
                            aria-label={`${p.name} ${t(`weekdays.${d}`)}`}
                            aria-invalid={val === null}
                            className={cn('h-8 w-20 text-right tabular-nums', isChanged && 'border-accent bg-accent/20')}
                            value={raw ?? fmt(current(k))}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setCell(k, e.target.value)}
                            onKeyDown={(e) => onKeyDown(e, r, c)}
                          />
                        ) : (
                          <span className="block text-right tabular-nums">{fmt(current(k))}</span>
                        )}
                      </TableCell>
                    )
                  })
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="sticky left-0 z-[1] max-w-40 bg-card sm:max-w-none">
                        <div className="truncate font-medium">{p.name}</div>
                        <div className="text-xs text-muted-foreground">{t(`units.${p.unit}`)} · {supplierName.get(p.supplier_id)}</div>
                      </TableCell>
                      {cells}
                      <TableCell className="text-right font-medium tabular-nums">{fmt(total)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </QueryState>
      </Card>

      <AlertDialog open={blocker.state === 'blocked'}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('plan.leaveTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('plan.leaveText')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => blocker.reset?.()}>{t('plan.stay')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => blocker.proceed?.()}>{t('plan.leave')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
