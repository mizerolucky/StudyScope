import { useState, type FormEvent } from 'react'
import { supabase } from './supabaseClient'
import { useDelayedLoading } from './useDelayedLoading'

export default function SignInForm() {
  const [expanded, setExpanded] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const showSigningIn = useDelayedLoading(isSubmitting, 200)

  const collapse = () => {
    setExpanded(false)
    setEmail('')
    setPassword('')
    setError(null)
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setIsSubmitting(true)
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    setIsSubmitting(false)
    if (signInError) {
      setError(signInError.message)
      return
    }
    collapse()
  }

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="flex min-h-11 items-center text-sm font-medium text-text hover:text-accent"
      >
        Sign in
      </button>
    )
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      {/* text-base (16px), not text-sm — anything smaller makes iOS Safari
          zoom the page in on focus. */}
      <input
        type="email"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value)
          setError(null)
        }}
        placeholder="Email"
        autoComplete="email"
        required
        className="min-h-11 rounded-md border border-border bg-surface px-2 py-1.5 text-base outline-none focus:border-accent"
      />
      <input
        type="password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value)
          setError(null)
        }}
        placeholder="Password"
        autoComplete="current-password"
        required
        className="min-h-11 rounded-md border border-border bg-surface px-2 py-1.5 text-base outline-none focus:border-accent"
      />
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-11 flex-1 rounded-md bg-accent px-2 py-1.5 text-sm font-medium text-accent-foreground disabled:opacity-50"
        >
          {showSigningIn ? 'Signing in…' : 'Sign in'}
        </button>
        <button
          type="button"
          onClick={collapse}
          className="min-h-11 rounded-md border border-border px-3 py-1.5 text-sm text-text-muted hover:bg-surface-raised"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
