import { useContext } from 'react'
import { AuthContext } from './AuthProvider'

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** For pages behind <ProtectedRoute>: the account is guaranteed to be ready. */
export function useAccount() {
  const { state } = useAuth()
  if (state.status !== 'ready') throw new Error('useAccount used outside a protected route')
  return state
}
