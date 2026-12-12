import { clearToken, markNeedsSignIn } from "./store"

type ExpiredSessionHandler = () => Promise<void>

let handler: ExpiredSessionHandler | null = null

export const registerExpiredSessionHandler = (
  next: ExpiredSessionHandler
): void => {
  handler = next
}

/**
 * Ends the session the API answered 401 for. The mutator cannot import the
 * session lifecycle: the lifecycle removes this phone's push device through the
 * generated client, which imports the mutator. The session provider registers
 * the full teardown; with none registered only the local token goes.
 */
export const endExpiredSession = async (): Promise<void> => {
  if (handler !== null) {
    await handler()
    return
  }
  await clearToken()
  markNeedsSignIn()
}
