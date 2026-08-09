import { useEffect, useState } from 'react'

export type ThemeChoice = 'light' | 'dark' | 'system'

// Kept in lockstep with the inline pre-paint script in index.html.
const STORAGE_KEY = 'studyscope-theme'

function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function resolve(choice: ThemeChoice): 'light' | 'dark' {
  return choice === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : choice
}

function applyTheme(choice: ThemeChoice) {
  document.documentElement.classList.toggle('dark', resolve(choice) === 'dark')
}

function getStoredTheme(): ThemeChoice {
  const stored = localStorage.getItem(STORAGE_KEY)
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeChoice>(getStoredTheme)

  // Re-applies on every choice change (redundant with the pre-paint script on
  // first mount, but that's what keeps later toggles in this tab working).
  // While 'system' is selected, also follow live OS theme changes.
  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system') return

    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme('system')
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [theme])

  const setTheme = (choice: ThemeChoice) => {
    localStorage.setItem(STORAGE_KEY, choice)
    setThemeState(choice)
  }

  return { theme, setTheme }
}
