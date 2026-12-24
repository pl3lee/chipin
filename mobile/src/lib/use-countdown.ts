import { useState, useSyncExternalStore } from "react"

import { createCountdownStore } from "./countdown"

export const useCountdown = (initialSeconds: number) => {
  const [countdown] = useState(() => createCountdownStore(initialSeconds))
  const seconds = useSyncExternalStore(
    countdown.subscribe,
    countdown.getSnapshot,
    countdown.getSnapshot
  )
  return { seconds, reset: countdown.reset }
}
