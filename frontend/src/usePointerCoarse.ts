import { useEffect, useState } from 'react'

const QUERY = '(pointer: coarse)'

/** True on touch devices, false on mouse/trackpad — detected via the
 * `pointer` media feature rather than user-agent sniffing, so it stays
 * correct on touch laptops, devices that plug in a mouse, etc. */
export function usePointerCoarse(): boolean {
  const [isCoarse, setIsCoarse] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(QUERY).matches,
  )

  useEffect(() => {
    const mql = window.matchMedia(QUERY)
    const onChange = () => setIsCoarse(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  return isCoarse
}
