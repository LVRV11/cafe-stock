import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ConfirmButton } from '@/components/common/ConfirmButton'
import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useCategories, useCategoryMutations, useProducts } from '@/features/catalogue/api'
import type { Category } from '@/features/catalogue/types'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount } from '@/features/auth/useAuth'
import { errorMessage } from '@/lib/errors'

function CategoryRow({ c, count, canEdit }: { c: Category; count: number; canEdit: boolean }) {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const { update, remove } = useCategoryMutations(membership.cafeId)
  const [name, setName] = useState(c.name)

  const commit = () => {
    const v = name.trim()
    if (!v || v === c.name) return setName(c.name)
    update.mutate({ id: c.id, name: v, sort_order: c.sort_order }, {
      onSuccess: () => toast.success(t('common.saved')),
      onError: (e) => { setName(c.name); toast.error(errorMessage(e)) },
    })
  }

  return (
    <li className="flex items-center gap-3 py-2">
      {canEdit ? (
        <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} className="max-w-sm" />
      ) : (
        <span className="text-sm">{c.name}</span>
      )}
      <span className="text-xs text-muted-foreground">{t('categories.productCount', { count })}</span>
      {canEdit && (
        <ConfirmButton
          trigger={<Button variant="ghost" size="icon" className="ml-auto" aria-label={t('common.remove')}><Trash2 className="size-4" /></Button>}
          title={t('categories.deleteTitle', { name: c.name })}
          description={count > 0 ? t('categories.deleteWithProducts', { count }) : undefined}
          confirmLabel={t('common.remove')}
          onConfirm={() => remove.mutate(c.id, { onError: (e) => toast.error(errorMessage(e)) })}
        />
      )}
    </li>
  )
}

export function CategoriesPage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const canEdit = hasAtLeast(membership.role, 'admin')
  const categories = useCategories(membership.cafeId)
  const products = useProducts(membership.cafeId)
  const { create } = useCategoryMutations(membership.cafeId)
  const [newName, setNewName] = useState('')

  const add = () => {
    const v = newName.trim()
    if (!v) return
    create.mutate({ name: v, sort_order: (categories.data?.length ?? 0) + 1 }, {
      onSuccess: () => setNewName(''),
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t('categories.title')} description={t('categories.description')} />
      <Card>
        <CardContent>
          {canEdit && (
            <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); add() }}>
              <Input placeholder={t('categories.newPlaceholder')} value={newName} onChange={(e) => setNewName(e.target.value)} className="max-w-sm" />
              <Button type="submit" disabled={create.isPending || !newName.trim()}><Plus className="size-4" /> {t('common.add')}</Button>
            </form>
          )}
          <QueryState query={categories}>
            {(rows) => rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('categories.empty')}</p>
            ) : (
              <ul className="divide-y">
                {rows.map((c) => (
                  <CategoryRow key={c.id} c={c} canEdit={canEdit}
                    count={products.data?.filter((p) => p.category_id === c.id).length ?? 0} />
                ))}
              </ul>
            )}
          </QueryState>
        </CardContent>
      </Card>
    </div>
  )
}
