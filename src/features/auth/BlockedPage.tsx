import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/errors'
import { useAuth } from './useAuth'

export function BlockedPage() {
  const { t } = useTranslation()
  const { state, signOut, reload } = useAuth()
  const text =
    state.status === 'blocked'
      ? t(state.reason === 'inactive' ? 'auth.inactive' : 'auth.noMembership')
      : state.status === 'error'
        ? errorMessage(state.error)
        : ''
  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div className="max-w-sm space-y-4 text-center">
        <p className="text-sm">{text}</p>
        {state.status === 'error' && (
          <p className="break-all text-xs text-muted-foreground">
            {String((state.error as { message?: string })?.message ?? state.error)}
          </p>
        )}
        <div className="flex justify-center gap-2">
          {state.status === 'error' && <Button onClick={reload}>{t('errors.retry')}</Button>}
          <Button variant="outline" onClick={() => void signOut()}>
            {t('nav.signOut')}
          </Button>
        </div>
      </div>
    </div>
  )
}
