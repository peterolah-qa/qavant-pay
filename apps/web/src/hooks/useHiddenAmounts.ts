// DASH-02: "Hide amounts" – remembered for this browser tab only (sessionStorage): no request,
// no server state, and a new tab starts with amounts visible. Storage can be unavailable
// (private mode, blocked site data) – then it still works, just without remembering.
import { useCallback, useState } from 'react'

const KEY = 'qavant-pay.hide-amounts'

function read(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function useHiddenAmounts(): [hidden: boolean, toggle: () => void] {
  const [hidden, setHidden] = useState(read)
  const toggle = useCallback(() => {
    setHidden((was) => {
      const next = !was
      try {
        if (next) sessionStorage.setItem(KEY, '1')
        else sessionStorage.removeItem(KEY)
      } catch {
        /* not remembered, still hidden on this screen */
      }
      return next
    })
  }, [])
  return [hidden, toggle]
}
