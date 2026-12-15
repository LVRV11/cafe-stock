import { useTranslation } from 'react-i18next'

export function FullPageLoader() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-svh items-center justify-center text-sm text-muted-foreground" role="status">
      {t('common.loading')}
    </div>
  )
}
