import { Check, Loader2 } from 'lucide-react'
import { useMemo, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ConfirmButton } from '@/components/common/ConfirmButton'
import { NativeSelect } from '@/components/common/NativeSelect'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { Supplier } from '@/features/catalogue/types'
import { useAccount } from '@/features/auth/useAuth'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { SearchBox } from './StockCheckPage'
import { useCompleteStockCheck, useSaveStockItem, useStartStockCheck, useStockItems, type StockCheck, type StockItem } from './api'

const QTY_RE = /^\d{0,9}([.,]\d{0,3})?$/
/** '' -> null (not counted), invalid -> undefined. */
function parseQty(raw: string): number | null | undefined {
  const s = raw.trim().replace(',', '.')
  if (s === '') return null
  if (!QTY_RE.test(s) || s === '.') return undefined
  return Number(s)
}
const fmt = (n: number | null) => (n === null ? '' : String(Number(n.toFixed(3))))

export function CountList({ check, suppliers }: { check: StockCheck; suppliers: Supplier[] }) {
  const { t } = useTranslation()
  const { membership, profile } = useAccount()
  const items = useStockItems(check.id)
  const save = useSaveStockItem(check.id, profile.id)
  const complete = useCompleteStockCheck(membership.cafeId)
  const addSuppliers = useStartStockCheck(membership.cafeId)
  const [edits, setEdits] = useState<Map<string, string>>(new Map())
  const [saving, setSaving] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [addId, setAddId] = useState('')

  const supplierName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers])
  const list = useMemo(() => items.data ?? [], [items.data])
  const counted = list.filter((i) => i.qty !== null).length
  const inCheck = new Set(list.map((i) => i.product.supplier_id))
  const notInCheck = suppliers.filter((s) => s.is_active && !inCheck.has(s.id))

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase()
    const map = new Map<string, StockItem[]>()
    for (const i of list) {
      if (q && !i.product.name.toLowerCase().includes(q)) continue
      if (onlyMissing && i.qty !== null) continue
      const arr = map.get(i.product.supplier_id) ?? []
      arr.push(i)
      map.set(i.product.supplier_id, arr)
    }
    return [...map.entries()].sort((a, b) => (supplierName.get(a[0]) ?? '').localeCompare(supplierName.get(b[0]) ?? ''))
  }, [list, search, onlyMissing, supplierName])

  const commit = (item: StockItem) => {
    const raw = edits.get(item.id)
    if (raw === undefined) return
    const qty = parseQty(raw)
    if (qty === undefined) return // invalid: keep the text, the field shows red
    if (qty === item.qty) {
      setEdits((m) => { const n = new Map(m); n.delete(item.id); return n })
      return
    }
    setSaving((s) => new Set(s).add(item.id))
    // mutateAsync, not mutate(): per-call callbacks of mutate() only run for
    // the latest call, and people save many lines quickly one after another.
    const clear = () => setEdits((m) => { const n = new Map(m); n.delete(item.id); return n })
    save.mutateAsync({ id: item.id, version: item.version, qty })
      .then(clear, (e: unknown) => {
        toast.error(`${item.product.name}: ${errorMessage(e)}`)
        clear()
      })
      .finally(() => setSaving((s) => { const n = new Set(s); n.delete(item.id); return n }))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const all = [...document.querySelectorAll<HTMLInputElement>('[data-count]')]
    const idx = all.indexOf(e.currentTarget)
    const next = all[idx + (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1)]
    e.preventDefault()
    if (next) { next.focus(); next.select() } else e.currentTarget.blur()
  }

  const pendingEdits = [...edits.values()].some((v) => parseQty(v) !== undefined) || saving.size > 0
  const missing = list.length - counted

  const onComplete = () => {
    complete.mutate({ id: check.id, version: check.version }, {
      onSuccess: () => toast.success(t('stock.completed')),
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  return (
    <div className="space-y-4">
      <div className="sticky top-14 z-10 rounded-md border bg-card p-3 shadow-xs lg:top-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-40 flex-1">
            <p className="text-sm font-medium">{t('stock.progress', { counted, total: list.length })}</p>
            <div className="mt-1 h-2 overflow-hidden rounded bg-muted">
              <div className="h-full bg-success transition-all" style={{ width: `${list.length ? (counted / list.length) * 100 : 0}%` }} />
            </div>
          </div>
          <ConfirmButton
            trigger={<Button disabled={missing > 0 || pendingEdits || complete.isPending}>{t('stock.complete')}</Button>}
            title={t('stock.completeTitle')}
            description={t('stock.completeText')}
            confirmLabel={t('stock.complete')}
            onConfirm={onComplete}
          />
        </div>
        {missing > 0 && <p className="mt-2 text-xs text-muted-foreground">{t('stock.missing', { count: missing })}</p>}
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <SearchBox value={search} onChange={setSearch} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
          {t('stock.onlyMissing')}
        </label>
      </div>

      <QueryState query={items} rows={8}>
        {() => (
          <div className="space-y-4">
            {groups.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">{t('products.empty')}</p>}
            {groups.map(([supplierId, rows]) => (
              <Card key={supplierId} className="gap-0 overflow-hidden p-0">
                <div className="border-b bg-muted/40 px-4 py-2 text-sm font-semibold">{supplierName.get(supplierId) ?? '—'}</div>
                <ul className="divide-y">
                  {rows.map((i) => {
                    const raw = edits.get(i.id)
                    const invalid = raw !== undefined && parseQty(raw) === undefined
                    return (
                      <li key={i.id} className="flex items-center gap-3 px-4 py-2">
                        <label htmlFor={`count-${i.id}`} className="flex-1 text-sm">{i.product.name}</label>
                        <span className="w-4">
                          {saving.has(i.id) ? <Loader2 className="size-4 animate-spin text-muted-foreground" />
                            : i.qty !== null && raw === undefined ? <Check className="size-4 text-success" /> : null}
                        </span>
                        <Input
                          id={`count-${i.id}`}
                          data-count
                          inputMode="decimal"
                          aria-invalid={invalid}
                          className={cn('h-9 w-24 text-right tabular-nums', i.qty === null && raw === undefined && 'border-dashed')}
                          placeholder="—"
                          value={raw ?? fmt(i.qty)}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEdits((m) => new Map(m).set(i.id, e.target.value))}
                          onBlur={() => commit(i)}
                          onKeyDown={onKeyDown}
                        />
                        <span className="w-12 text-xs text-muted-foreground">{t(`units.${i.product.unit}`)}</span>
                      </li>
                    )
                  })}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </QueryState>

      {notInCheck.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-3 text-sm">
          <span className="text-muted-foreground">{t('stock.addSupplier')}</span>
          <NativeSelect className="w-auto min-w-48" value={addId} onChange={(e) => setAddId(e.target.value)}>
            <option value="">{t('stock.pickSupplier')}</option>
            {notInCheck.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </NativeSelect>
          <Button size="sm" variant="outline" disabled={!addId || addSuppliers.isPending}
            onClick={() => addSuppliers.mutate([addId], { onSuccess: () => setAddId(''), onError: (e) => toast.error(errorMessage(e)) })}>
            {t('common.add')}
          </Button>
        </div>
      )}
    </div>
  )
}
