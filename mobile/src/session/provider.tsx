import type { ReactNode } from "react"
import { createContext, useContext, useEffect, useMemo } from "react"
import type { SessionActions } from "./actions"
import { createSessionActions } from "./actions"
import { registerExpiredSessionHandler } from "./expiry"
import { endSession } from "./lifecycle"
import { hydrateSession } from "./store"

const SessionActionsContext = createContext<SessionActions | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const actions = useMemo(() => createSessionActions(), [])

  useEffect(() => {
    // Before the first request: the API's 401 path ends the session here.
    registerExpiredSessionHandler(() => endSession("expired"))
    void hydrateSession()
  }, [])

  return (
    <SessionActionsContext.Provider value={actions}>
      {children}
    </SessionActionsContext.Provider>
  )
}

export function useSessionActions(): SessionActions {
  const actions = useContext(SessionActionsContext)
  if (!actions) {
    throw new Error("useSessionActions must be used inside SessionProvider.")
  }
  return actions
}
