import { type ReactNode, useCallback } from "react"
import { useRouteLoaderData } from "react-router"
import { toast } from "sonner"
import { getV1Me } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

export const useToastAccount = () =>
  useRouteLoaderData<{ me: { id: string } }>("routes/app-layout")?.me.id

export function AccountToastContent({
  account,
  children,
  id,
}: {
  account: string
  children: ReactNode
  id: string
}) {
  const current = useToastAccount()
  const dismiss = useCallback(
    (node: HTMLSpanElement | null) => {
      if (node !== null) {
        toast.dismiss(id)
      }
    },
    [id]
  )
  return current === account ? children : <span hidden ref={dismiss} />
}

export const isCurrentToastAccount = async (account: string) => {
  try {
    const response = await getV1Me({ cache: "no-store" })
    return successData(response.data)?.id === account
  } catch {
    return false
  }
}

export const accountToastAction = (account: string) => {
  let used = false
  return async (action: () => void) => {
    if (used) {
      return
    }
    used = true
    if (await isCurrentToastAccount(account)) {
      action()
    }
  }
}
