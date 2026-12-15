import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

function Message({ title, text, showHome = true }: { title: string; text: string; showHome?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-[60svh] items-center justify-center p-6">
      <div className="max-w-md space-y-3 text-center">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{text}</p>
        {showHome && (
          <Button asChild variant="outline">
            <Link to="/">{t('errors.backHome')}</Link>
          </Button>
        )}
      </div>
    </div>
  )
}

export function NotFound() {
  const { t } = useTranslation()
  return <Message title={t('errors.notFound')} text={t('errors.notFoundText')} />
}

export function AccessDenied() {
  const { t } = useTranslation()
  return <Message title={t('errors.accessDenied')} text={t('errors.accessDeniedText')} />
}

export function ConfigMissing() {
  const { t } = useTranslation()
  return <Message title={t('errors.configMissing')} text={t('errors.configMissingText')} showHome={false} />
}
