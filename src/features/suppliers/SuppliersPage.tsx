import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useSuppliers } from '@/features/catalogue/api'
import { hasAtLeast } from '@/features/auth/roles'
import { useAccount } from '@/features/auth/useAuth'
import { normaliseTime } from '@domain'
import { ScheduleSummary } from './scheduleText'

export function SuppliersPage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const isAdmin = hasAtLeast(membership.role, 'admin')
  const suppliers = useSuppliers(membership.cafeId)
  const navigate = useNavigate()

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t('suppliers.title')}
        description={t('suppliers.description')}
        actions={
          isAdmin && (
            <Button asChild>
              <Link to="/suppliers/new">
                <Plus className="size-4" /> {t('suppliers.add')}
              </Link>
            </Button>
          )
        }
      />
      <p className="mb-3 text-sm text-muted-foreground">
        <span className="font-bold text-red-700">{t('suppliers.legendWeOrder')}</span> · {t('suppliers.legendOther')}
      </p>
      <Card className="py-0">
        <QueryState query={suppliers}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">{t('suppliers.empty')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('suppliers.name')}</TableHead>
                    <TableHead>{t('suppliers.schedule')}</TableHead>
                    <TableHead>{t('suppliers.cutoff')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('suppliers.contact')}</TableHead>
                    <TableHead>{t('common.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((s) => (
                    <TableRow
                      key={s.id}
                      className={isAdmin ? 'cursor-pointer' : undefined}
                      onClick={isAdmin ? () => navigate(`/suppliers/${s.id}`) : undefined}
                    >
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell className="whitespace-normal"><ScheduleSummary t={t} slots={s.supplier_order_schedules} /></TableCell>
                      <TableCell>{normaliseTime(s.default_cutoff_time)}</TableCell>
                      <TableCell className="hidden whitespace-normal text-muted-foreground md:table-cell">
                        {[s.contact_name, s.phone, s.email].filter(Boolean).join(' · ')}
                      </TableCell>
                      <TableCell>
                        <span className={s.is_active ? 'text-success' : 'text-muted-foreground'}>
                          {t(s.is_active ? 'common.active' : 'common.inactive')}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )
          }
        </QueryState>
      </Card>
    </div>
  )
}
