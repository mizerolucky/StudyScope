import { useEffect, useState } from 'react'

/** Turns a raw `isLoading` boolean into one that only flips true after it's
 * been true for `delayMs` continuously — so a request that resolves in,
 * say, 80ms never shows a loading indicator at all. Flashing a spinner for
 * a fraction of a second reads as more broken than just waiting a beat. */
export function useDelayedLoading(isLoading: boolean, delayMs = 200): boolean {
  const [showLoading, setShowLoading] = useState(false)

  useEffect(() => {
    if (!isLoading) {
      setShowLoading(false)
      return
    }
    const timer = setTimeout(() => setShowLoading(true), delayMs)
    return () => clearTimeout(timer)
  }, [isLoading, delayMs])

  return showLoading
}
