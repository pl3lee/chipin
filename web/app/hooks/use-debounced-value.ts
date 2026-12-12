import { useEffect, useState } from "react"

export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    if (value === debounced) {
      return
    }

    const timer = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [debounced, delayMs, value])

  return debounced
}
