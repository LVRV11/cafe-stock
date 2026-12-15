import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCategories, useProducts, useSuppliers } from '@/features/catalogue/api'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount } from '@/features/auth/useAuth'
import { PlanChangesTab } from './PlanChangesTab'
import { WeeklyPlanTab } from './WeeklyPlanTab'

export function WeeklyPlanPage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const isAdmin = hasAtLeast(membership.role, 'admin')
  const products = useProducts(membership.cafeId)
  const suppliers = useSuppliers(membership.cafeId)
  const categories = useCategories(membership.cafeId)

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t('plan.title')} description={t('plan.description')} />
      <QueryState query={products} rows={6}>
        {(list) => list.length === 0 ? (
          <div className="rounded-md border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">{t('plan.empty')}</p>
            <Button asChild variant="outline" className="mt-3"><Link to="/products">{t('nav.products')}</Link></Button>
          </div>
        ) : (
          <Tabs defaultValue="weekly">
            <TabsList className="mb-4">
              <TabsTrigger value="weekly">{t('plan.tabWeekly')}</TabsTrigger>
              <TabsTrigger value="changes">{t('plan.tabChanges')}</TabsTrigger>
            </TabsList>
            <TabsContent value="weekly">
              <WeeklyPlanTab cafeId={membership.cafeId} isAdmin={isAdmin} products={list}
                suppliers={suppliers.data ?? []} categories={categories.data ?? []} />
            </TabsContent>
            <TabsContent value="changes">
              <PlanChangesTab cafeId={membership.cafeId} timezone={membership.timezone} isAdmin={isAdmin} products={list} />
            </TabsContent>
          </Tabs>
        )}
      </QueryState>
    </div>
  )
}
