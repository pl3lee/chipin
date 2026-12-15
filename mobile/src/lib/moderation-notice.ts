type Listener = (message: string) => void

const listeners = new Set<Listener>()

export const subscribeToModeration = (listener: Listener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const announceModeration = (message: string) => {
  for (const listener of listeners) {
    listener(message)
  }
}
