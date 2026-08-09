import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!url || !publishableKey) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY — copy frontend/.env.example to frontend/.env.local and fill them in.',
  )
}

// persistSession (default true) keeps a signed-in user logged in across
// reloads via localStorage, and autoRefreshToken (default true) refreshes
// the access token before it expires — both are exactly what we want for a
// signed-in identity. Neither applies to the separate, in-memory-only
// anonymous session id in session.ts.
export const supabase = createClient(url, publishableKey)
