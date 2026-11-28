import { useQueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { createContext, useContext, useEffect, useMemo } from "react"
import type { SessionActions } from "./actions"
import { createSessionActions } from "./actions"
import { hydrateSession } from "./store"

const SessionActionsContext = createContext<SessionActions | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const actions = useMemo(
    () => createSessionActions({ queryClient }),
    [queryClient]
  )

  useEffect(() => {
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
