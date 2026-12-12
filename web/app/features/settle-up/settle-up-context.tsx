import type { Expense } from "@chipin/core/generated/model"
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react"

import { SettleUpDialog } from "./settle-up-dialog"

export type SettleUpOpenOptions = {
  groupId?: string
  personId?: string
  payment?: Expense
}

type SettleUpRequest = {
  key: number
  options: SettleUpOpenOptions
}

type SettleUpContextValue = {
  open: (options?: SettleUpOpenOptions) => void
}

const SettleUpContext = createContext<SettleUpContextValue | null>(null)

export function useSettleUp() {
  const context = useContext(SettleUpContext)

  if (!context) {
    throw new Error("useSettleUp must be used inside SettleUpProvider")
  }

  return context
}

export function useOptionalSettleUp() {
  return useContext(SettleUpContext)
}

export function SettleUpProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<SettleUpRequest | null>(null)

  const open = useCallback((options?: SettleUpOpenOptions) => {
    setRequest((current) => ({
      key: (current?.key ?? 0) + 1,
      options: options ?? {},
    }))
  }, [])

  const value = useMemo<SettleUpContextValue>(() => ({ open }), [open])

  return (
    <SettleUpContext.Provider value={value}>
      {children}
      <SettleUpDialog
        key={request?.key ?? "closed"}
        onClose={() => setRequest(null)}
        open={request !== null}
        options={request?.options ?? {}}
      />
    </SettleUpContext.Provider>
  )
}
