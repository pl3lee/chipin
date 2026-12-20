import { useState, useSyncExternalStore } from "react"

type DebouncedValue<T> = {
  readonly debounced: T
  readonly setValue: (next: T) => void
  readonly value: T
}

function createDebouncedStore<T>(initial: T, delayMs: number) {
  let value = initial
  let debounced = initial
  let timer: ReturnType<typeof setTimeout> | null = null
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) {
      listener()
    }
  }

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  let snapshot: DebouncedValue<T> = {
    debounced,
    setValue,
    value,
  }

  function setValue(next: T) {
    if (Object.is(next, value)) {
      return
    }
    value = next
    snapshot = { ...snapshot, value }
    notify()
    clearTimer()
    if (Object.is(value, debounced)) {
      return
    }
    timer = setTimeout(() => {
      timer = null
      if (Object.is(debounced, value)) {
        return
      }
      debounced = value
      snapshot = { ...snapshot, debounced }
      notify()
    }, delayMs)
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        clearTimer()
      }
    }
  }

  const getSnapshot = () => snapshot

  return { getSnapshot, subscribe }
}

export function useDebouncedValue<T>(
  initial: T,
  delayMs = 250
): DebouncedValue<T> {
  const [store] = useState(() => createDebouncedStore(initial, delayMs))
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot
  )
}
