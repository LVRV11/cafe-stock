import i18n from '@/i18n'

interface MaybePgError {
  code?: string
  message?: string
  status?: number
}

/** Turns Supabase / Postgres / network errors into a message for people. */
export function errorMessage(error: unknown): string {
  const e = (error ?? {}) as MaybePgError
  if (error instanceof TypeError && /fetch/i.test(error.message)) return i18n.t('errors.network')
  if (e.code === '42501' || e.status === 403) return i18n.t('errors.forbidden')
  if (e.code === '40001' || e.message === 'version_conflict') return i18n.t('errors.conflict')
  if (e.code === '23505') return i18n.t('errors.duplicate')
  if (e.code === '23503') return i18n.t('errors.inUse')
  if (e.message === 'demo_already_loaded') return i18n.t('settings.demoAlreadyLoaded')
  if (e.message?.startsWith('missing_quantities')) return i18n.t('stock.missingError')
  if (e.message === 'reason_required') return i18n.t('orders.reasonRequired')
  if (e.message?.startsWith('invalid_transition')) return i18n.t('errors.forbidden')
  if (e.message === 'empty_order') return i18n.t('calc.emptyOrder')
  if (e.message?.startsWith('invalid_status')) return i18n.t('errors.conflict')
  if (e.message?.includes('start_stock_check') || e.message?.includes('Could not find the function')) return i18n.t('errors.migrationMissing')
  return i18n.t('errors.generic')
}
