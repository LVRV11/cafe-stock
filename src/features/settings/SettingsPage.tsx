import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ConfirmButton } from '@/components/common/ConfirmButton'
import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useDemoData } from '@/features/catalogue/api'
import { useAccount } from '@/features/auth/useAuth'
import { errorMessage } from '@/lib/errors'

export function SettingsPage() {
  const { t } = useTranslation()
  const { membership } = useAccount()
  const demo = useDemoData(membership.cafeId)

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t('settings.title')} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('settings.demoTitle')}</CardTitle>
          <p className="text-sm text-muted-foreground">{t('settings.demoText')}</p>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button disabled={demo.load.isPending}
            onClick={() => demo.load.mutate(undefined, {
              onSuccess: () => toast.success(t('settings.demoLoaded')),
              onError: (e) => toast.error(errorMessage(e)),
            })}>
            {t('settings.loadDemo')}
          </Button>
          <ConfirmButton
            trigger={<Button variant="outline" disabled={demo.remove.isPending}>{t('settings.deleteDemo')}</Button>}
            title={t('settings.deleteDemoTitle')}
            description={t('settings.deleteDemoText')}
            confirmLabel={t('settings.deleteDemo')}
            onConfirm={() => demo.remove.mutate(undefined, {
              onSuccess: () => toast.success(t('settings.demoDeleted')),
              onError: (e) => toast.error(errorMessage(e)),
            })}
          />
        </CardContent>
      </Card>
    </div>
  )
}
