import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { AccessDenied } from '@/app/StatusPages'
import { FullPageLoader } from '@/components/common/FullPageLoader'
import { hasAtLeast, type Role } from './roles'
import { useAuth } from './useAuth'
import { BlockedPage } from './BlockedPage'

/** Guards a route: requires a signed-in, active cafe member with at least `minRole`. */
export function ProtectedRoute({ children, minRole = 'employee' }: { children: ReactNode; minRole?: Role }) {
  const { state } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') return <FullPageLoader />
  if (state.status === 'signedOut') return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (state.status === 'blocked' || state.status === 'error') return <BlockedPage />
  if (!hasAtLeast(state.membership.role, minRole)) return <AccessDenied />
  return <>{children}</>
}
