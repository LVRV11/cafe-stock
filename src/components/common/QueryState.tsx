import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors'

/** Standard loading / error rendering for a react-query result. */
export function QueryState<T>({
  query,
  children,
  rows = 3,
}: {
  query: { isPending: boolean; isError: boolean; error: unknown; data: T | undefined; refetch: () => unknown }
  children: (data: T) => ReactNode
  rows?: number
}) {
  const { t } = useTranslation()
  if (query.isPending)
    return (
      <div className="space-y-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-5 w-full" />
        ))}
      </div>
    )
  if (query.isError)
    return (
      <div className="flex items-center justify-between gap-2 text-sm text-destructive">
        <span>{errorMessage(query.error)}</span>
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
          {t('errors.retry')}
        </Button>
      </div>
    )
  return <>{children(query.data as T)}</>
}
