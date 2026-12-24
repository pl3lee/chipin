import { useCallback, useState, useSyncExternalStore } from "react"

type DebouncedStore<T> = {
  listeners: Set<() => void>
  value: T
}

export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [store] = useState<DebouncedStore<T>>(() => ({
    listeners: new Set(),
    value,
  }))

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      store.listeners.add(onStoreChange)
      let timer: number | undefined
      if (!Object.is(store.value, value)) {
        timer = window.setTimeout(() => {
          store.value = value
          for (const listener of store.listeners) {
            listener()
          }
        }, delayMs)
      }
      return () => {
        if (timer !== undefined) {
          window.clearTimeout(timer)
        }
        store.listeners.delete(onStoreChange)
      }
    },
    [delayMs, store, value]
  )

  return useSyncExternalStore(
    subscribe,
    () => store.value,
    () => store.value
  )
}
