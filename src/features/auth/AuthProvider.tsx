import type { Session } from '@supabase/supabase-js'
import { createContext, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { queryClient } from '@/lib/queryClient'
import { supabase } from '@/lib/supabase'
import type { Role } from './roles'

export interface Membership {
  cafeId: string
  cafeName: string
  timezone: string
  role: Role
}

export interface Profile {
  id: string
  fullName: string
  email: string | null
  isActive: boolean
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'error'; error: unknown }
  // Signed in, but not usable: no active cafe membership or deactivated.
  | { status: 'blocked'; reason: 'noMembership' | 'inactive'; session: Session }
  | { status: 'ready'; session: Session; profile: Profile; membership: Membership }

export interface AuthContextValue {
  state: AuthState
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  reload: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

async function loadAccount(session: Session): Promise<AuthState> {
  const userId = session.user.id
  const { data: profile, error: pErr } = await supabase
    .from('profiles')
    .select('id, full_name, email, is_active')
    .eq('id', userId)
    .maybeSingle()
  if (pErr) throw pErr
  if (profile && !profile.is_active) return { status: 'blocked', reason: 'inactive', session }

  // One cafe for now; if there are several, the first active one is used.
  const { data: members, error: mErr } = await supabase
    .from('cafe_members')
    .select('role, cafe_id, cafes(name, timezone)')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('created_at')
    .limit(1)
  if (mErr) throw mErr
  const m = members?.[0]
  if (!profile || !m) return { status: 'blocked', reason: 'noMembership', session }
  const cafe = m.cafes as unknown as { name: string; timezone: string }

  return {
    status: 'ready',
    session,
    profile: { id: profile.id, fullName: profile.full_name, email: profile.email, isActive: profile.is_active },
    membership: { cafeId: m.cafe_id, cafeName: cafe.name, timezone: cafe.timezone, role: m.role as Role },
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  // Reload the account when the signed-in user changes (not on every token refresh).
  const userId = session?.user.id
  useEffect(() => {
    if (session === undefined) return
    if (!session) {
      setState({ status: 'signedOut' })
      queryClient.clear()
      return
    }
    let cancelled = false
    setState({ status: 'loading' })
    loadAccount(session)
      .then((s) => !cancelled && setState(s))
      .catch((error) => !cancelled && setState({ status: 'error', error }))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, session === null, reloadKey])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error: error ? error.message : null }
  }, [])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
  }, [])

  const reload = useCallback(() => setReloadKey((k) => k + 1), [])

  const value = useMemo(() => ({ state, signIn, signOut, reload }), [state, signIn, signOut, reload])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
