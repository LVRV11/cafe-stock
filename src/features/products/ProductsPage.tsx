import { ArrowDown, ArrowUp, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { NativeSelect } from '@/components/common/NativeSelect'
import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCategories, useProducts, useSuppliers } from '@/features/catalogue/api'
import type { Product } from '@/features/catalogue/types'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount } from '@/features/auth/useAuth'
import { cn } from '@/lib/utils'
import { ProductDialog } from './ProductDialog'

type SortKey = 'name' | 'category' | 'supplier' | 'unit' | 'pack_size' | 'price_per_pack'

export function ProductsPage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const isAdmin = hasAtLeast(membership.role, 'admin')
  const products = useProducts(membership.cafeId)
  const suppliers = useSuppliers(membership.cafeId)
  const categories = useCategories(membership.cafeId)

  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [supplier, setSupplier] = useState('')
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 })
  const [editing, setEditing] = useState<Product | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  const supplierName = useMemo(() => new Map((suppliers.data ?? []).map((s) => [s.id, s.name])), [suppliers.data])
  const categoryName = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c.name])), [categories.data])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const value = (p: Product): string | number => {
      switch (sort.key) {
        case 'category': return categoryName.get(p.category_id ?? '') ?? ''
        case 'supplier': return supplierName.get(p.supplier_id) ?? ''
        case 'pack_size': return p.pack_size
        case 'price_per_pack': return p.price_per_pack ?? -1
        default: return p[sort.key]
      }
    }
    return (products.data ?? [])
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .filter((p) => !category || (category === 'none' ? !p.category_id : p.category_id === category))
      .filter((p) => !supplier || p.supplier_id === supplier)
      .filter((p) => status === 'all' || (status === 'active') === p.is_active)
      .sort((a, b) => {
        const va = value(a), vb = value(b)
        return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))) * sort.dir
      })
  }, [products.data, search, category, supplier, status, sort, categoryName, supplierName])

  const SortHead = ({ k, children, className }: { k: SortKey; children: string; className?: string }) => (
    <TableHead className={className}>
      <button type="button" className="inline-flex items-center gap-1 hover:text-primary"
        onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? (s.dir === 1 ? -1 : 1) : 1 }))}>
        {children}
        {sort.key === k && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </TableHead>
  )

  const openEditor = (p: Product | null) => { setEditing(p); setDialogOpen(true) }
  const noSuppliers = suppliers.data?.length === 0

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t('products.title')}
        description={t('products.count', { count: products.data?.length ?? 0 })}
        actions={isAdmin && (
          <>
            <Button asChild variant="outline"><Link to="/categories">{t('nav.categories')}</Link></Button>
            <Button onClick={() => openEditor(null)} disabled={noSuppliers}><Plus className="size-4" /> {t('products.add')}</Button>
          </>
        )}
      />
      {isAdmin && noSuppliers && (
        <p className="mb-4 rounded-md bg-accent/30 px-3 py-2 text-sm">
          {t('products.needSupplier')} <Link to="/suppliers/new" className="font-medium underline">{t('suppliers.add')}</Link>
        </p>
      )}

      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_12rem_12rem_9rem]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder={t('products.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <NativeSelect value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('products.category')}>
          <option value="">{t('products.allCategories')}</option>
          <option value="none">{t('products.noCategory')}</option>
          {categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </NativeSelect>
        <NativeSelect value={supplier} onChange={(e) => setSupplier(e.target.value)} aria-label={t('products.supplier')}>
          <option value="">{t('products.allSuppliers')}</option>
          {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </NativeSelect>
        <NativeSelect value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label={t('common.status')}>
          <option value="active">{t('common.active')}</option>
          <option value="inactive">{t('common.inactive')}</option>
          <option value="all">{t('common.all')}</option>
        </NativeSelect>
      </div>

      <Card className="py-0">
        <QueryState query={products}>
          {() => rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t('products.empty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead k="name">{t('products.name')}</SortHead>
                  <SortHead k="category" className="hidden md:table-cell">{t('products.category')}</SortHead>
                  <SortHead k="supplier">{t('products.supplier')}</SortHead>
                  <SortHead k="unit">{t('products.unitShort')}</SortHead>
                  <SortHead k="pack_size" className="text-right">{t('products.pack')}</SortHead>
                  <TableHead className="hidden text-right lg:table-cell">{t('products.minOrderShort')}</TableHead>
                  <SortHead k="price_per_pack" className="hidden text-right sm:table-cell">{t('products.priceShort')}</SortHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.id} className={cn(isAdmin && 'cursor-pointer', !p.is_active && 'text-muted-foreground')}
                    onClick={isAdmin ? () => openEditor(p) : undefined}>
                    <TableCell className="font-medium whitespace-normal">
                      {p.name}
                      {p.comment && <div className="text-xs font-normal text-muted-foreground">{p.comment}</div>}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{categoryName.get(p.category_id ?? '') ?? '—'}</TableCell>
                    <TableCell className="whitespace-normal">{supplierName.get(p.supplier_id)}</TableCell>
                    <TableCell>{p.unit}</TableCell>
                    <TableCell className="text-right">{p.pack_size}</TableCell>
                    <TableCell className="hidden text-right lg:table-cell">{p.min_order_qty || '—'}</TableCell>
                    <TableCell className="hidden text-right sm:table-cell">{p.price_per_pack === null ? '—' : `€${p.price_per_pack.toFixed(2)}`}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </QueryState>
      </Card>

      {isAdmin && (
        <ProductDialog open={dialogOpen} onOpenChange={setDialogOpen} product={editing}
          suppliers={suppliers.data ?? []} categories={categories.data ?? []} />
      )}
    </div>
  )
}
