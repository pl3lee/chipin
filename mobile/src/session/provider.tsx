import type { ReactNode } from "react"
import { createContext, useContext, useMemo } from "react"
import type { SessionActions } from "./actions"
import { createSessionActions } from "./actions"

const SessionActionsContext = createContext<SessionActions | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const actions = useMemo(() => createSessionActions(), [])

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
