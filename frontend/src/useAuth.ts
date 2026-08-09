import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabaseClient'

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null)
  // True only until the first getSession() resolves, so callers can avoid
  // fetching data with the wrong (momentarily unknown) auth header.
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })

    // Fires on sign-in, sign-out, and token refresh — including refreshes
    // the client does automatically in the background.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
    })

    return () => subscription.unsubscribe()
  }, [])

  return { session, loading, signOut: () => supabase.auth.signOut() }
}
