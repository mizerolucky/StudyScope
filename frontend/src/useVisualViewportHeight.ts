import { useEffect } from 'react'

/** Keeps the --app-height CSS variable in sync with window.visualViewport's
 * live height. Exists because 100dvh alone isn't enough: iOS Safari in
 * particular doesn't reliably shrink the dynamic viewport when the
 * on-screen keyboard opens, which would leave a `bottom: 0`-pinned element
 * (the composer) hidden behind the keyboard instead of sitting above it.
 * visualViewport.resize fires when the keyboard opens/closes and tracks the
 * true visible area, so this is the more reliable source everywhere it's
 * available — browsers without it just keep the CSS 100dvh fallback. */
export function useVisualViewportHeight(): void {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return

    const setHeight = () => {
      document.documentElement.style.setProperty('--app-height', `${vv.height}px`)
    }
    setHeight()

    vv.addEventListener('resize', setHeight)
    vv.addEventListener('scroll', setHeight)
    return () => {
      vv.removeEventListener('resize', setHeight)
      vv.removeEventListener('scroll', setHeight)
    }
  }, [])
}
