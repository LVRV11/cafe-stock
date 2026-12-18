import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

const styles: Record<string, string> = {
  draft: 'bg-muted text-muted-foreground',
  confirmed: 'bg-primary/10 text-primary',
  sent: 'bg-accent/30 text-accent-foreground',
  partially_received: 'bg-warning/25 text-accent-foreground',
  received: 'bg-success/15 text-success',
  cancelled: 'bg-destructive/10 text-destructive',
  ordered: 'bg-primary/10 text-primary',
  arriving_today: 'bg-accent/50 text-accent-foreground',
  delivered: 'bg-success/15 text-success',
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation()
  return (
    <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', styles[status] ?? styles.draft)}>
      {t(`status.${status}`)}
    </span>
  )
}
