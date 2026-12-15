import { createClient } from '@supabase/supabase-js'
import { env, isSupabaseConfigured } from './env'

// The anon key is public by design; access is enforced by Row Level Security.
export const supabase = createClient(
  env.supabaseUrl ?? 'http://localhost:54321',
  env.supabaseAnonKey ?? 'missing-anon-key',
  { auth: { persistSession: true, autoRefreshToken: true } },
)

export { isSupabaseConfigured }
