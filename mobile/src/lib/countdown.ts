export type CountdownStore = {
  getSnapshot: () => number
  reset: (seconds: number) => void
  subscribe: (listener: () => void) => () => void
}

const countdownSeconds = (seconds: number): number =>
  Number.isFinite(seconds) ? Math.max(0, Math.trunc(seconds)) : 0

export const createCountdownStore = (
  initialSeconds: number
): CountdownStore => {
  let remaining = countdownSeconds(initialSeconds)
  let timer: ReturnType<typeof setTimeout> | null = null
  const listeners = new Set<() => void>()

  const clear = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const emit = () => {
    for (const listener of listeners) {
      listener()
    }
  }

  const schedule = () => {
    if (timer !== null || remaining <= 0 || listeners.size === 0) {
      return
    }
    timer = setTimeout(tick, 1000)
  }

  const tick = () => {
    timer = null
    if (remaining <= 0 || listeners.size === 0) {
      return
    }
    remaining -= 1
    if (remaining > 0) {
      schedule()
    }
    emit()
  }

  return {
    getSnapshot: () => remaining,
    reset: (seconds) => {
      const next = countdownSeconds(seconds)
      if (next === remaining) {
        return
      }
      clear()
      remaining = next
      emit()
      schedule()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      schedule()
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          clear()
        }
      }
    },
  }
}
