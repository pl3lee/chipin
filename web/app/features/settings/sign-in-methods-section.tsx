import { isSignInMethodsUnavailable } from "@chipin/core/person"
import {
  disconnectSignInMethodDescription,
  disconnectSignInMethodTitle,
  ONLY_SIGN_IN_METHOD_PILL,
  onlySignInMethodReason,
  resolveSignInConnectUrl,
  signInConnectUnavailableMessage,
  signInProviderLabel,
} from "@chipin/core/sign-in-methods"
import { useQueryClient } from "@tanstack/react-query"
import { useLayoutEffect, useRef, useState } from "react"
import { useLocation, useSearchParams } from "react-router"
import { toast } from "sonner"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Skeleton } from "~/components/ui/skeleton"
import { EmailMethodDialog } from "~/features/settings/email-method-dialog"
import { SettingsSection } from "~/features/settings/settings-section"
import { errorMessage } from "~/features/shell/error-message"
import {
  getGetV1MeSignInMethodsQueryKey,
  useDeleteV1MeSignInMethodsProvider,
  useGetV1MeSignInMethods,
  usePostV1MeSignInMethodsByProviderConnect,
  usePostV1MeSignInMethodsConnectFinish,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import {
  CONNECT_CODE_PARAM,
  CONNECT_RESULT_PARAM,
  CONNECTED_MESSAGE,
  connectFailureMessage,
  methodAddress,
  type SignInMethod,
  signInMethodErrorMessage,
} from "./sign-in-methods"

export function SignInMethodsSection() {
  const queryClient = useQueryClient()
  const methodsQuery = useGetV1MeSignInMethods()
  const startConnect = usePostV1MeSignInMethodsByProviderConnect()
  const finishConnect = usePostV1MeSignInMethodsConnectFinish()
  const disconnectProvider = useDeleteV1MeSignInMethodsProvider()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const [pendingProvider, setPendingProvider] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirming, setConfirming] = useState<{
    method: SignInMethod
    connectedCount: number
  } | null>(null)
  const [emailDialogOpen, setEmailDialogOpen] = useState(false)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const settledCode = useRef<string | null>(null)
  const settledResult = useRef<string | null>(null)
  const mounted = useRef(false)
  const latestConnection = useRef({
    pathname: location.pathname,
    searchParams,
    setSearchParams,
  })

  const methods = successData(methodsQuery.data?.data)?.methods ?? []
  const connectedCount = methods.filter((method) => method.connected).length
  const code = searchParams.get(CONNECT_CODE_PARAM)
  const result = searchParams.get(CONNECT_RESULT_PARAM)

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useLayoutEffect(() => {
    latestConnection.current = {
      pathname: location.pathname,
      searchParams,
      setSearchParams,
    }
  }, [location.pathname, searchParams, setSearchParams])

  useLayoutEffect(() => {
    if (!code && !result) {
      settledResult.current = null
      return
    }
    const originPath = latestConnection.current.pathname

    const settle = () => {
      const current = latestConnection.current
      if (
        !mounted.current ||
        current.pathname !== originPath ||
        current.searchParams.get(CONNECT_CODE_PARAM) !== code ||
        current.searchParams.get(CONNECT_RESULT_PARAM) !== result
      ) {
        return
      }
      const next = new URLSearchParams(current.searchParams)
      next.delete(CONNECT_CODE_PARAM)
      next.delete(CONNECT_RESULT_PARAM)
      current.setSearchParams(next, { replace: true })
    }

    const failure = connectFailureMessage(result)
    if (failure) {
      if (settledResult.current === result) {
        return
      }
      settledResult.current = result
      toast.error(failure)
      settle()
      return
    }
    if (!code) {
      if (settledResult.current === result) {
        return
      }
      settledResult.current = result
      settle()
      return
    }
    if (settledCode.current === code) {
      return
    }
    settledCode.current = code

    void (async () => {
      try {
        await finishConnect.mutateAsync({ data: { code } })
        toast.success(CONNECTED_MESSAGE)
        await queryClient.invalidateQueries()
        await methodsQuery.refetch()
      } catch (error) {
        toast.error(signInMethodErrorMessage(error))
      } finally {
        settle()
      }
    })()
  }, [code, finishConnect, methodsQuery, queryClient, result])

  const connect = async (provider: string) => {
    setRefusal(null)
    setRowErrors((current) => ({ ...current, [provider]: "" }))
    setPendingProvider(provider)

    try {
      const response = await startConnect.mutateAsync({ data: {}, provider })
      const body = successData(response.data)
      if (!body) {
        throw new Error("Connecting failed. Try again.")
      }
      const startUrl = resolveSignInConnectUrl(
        body.start_url,
        window.location.origin
      )
      if (startUrl === null) {
        setRowErrors((current) => ({
          ...current,
          [provider]: signInConnectUnavailableMessage(provider),
        }))
        setPendingProvider(null)
        return
      }
      window.location.assign(startUrl)
      setPendingProvider(null)
    } catch (error) {
      setRefusal(signInMethodErrorMessage(error))
      setPendingProvider(null)
    }
  }

  const disconnect = async (method: SignInMethod) => {
    setRefusal(null)
    setPendingProvider(method.provider)
    setConfirmOpen(false)

    try {
      await disconnectProvider.mutateAsync({ provider: method.provider })
      await queryClient.invalidateQueries()
      toast.success(`${signInProviderLabel(method.provider)} disconnected.`)
    } catch (error) {
      setRefusal(signInMethodErrorMessage(error))
    } finally {
      setPendingProvider(null)
    }
  }

  if (methodsQuery.isError && isSignInMethodsUnavailable(methodsQuery.error)) {
    return null
  }

  return (
    <SettingsSection
      description="Every way you can sign in to this ChipIn account."
      title="Sign-in methods"
    >
      {methodsQuery.isPending ? (
        <div className="space-y-2">
          {[0, 1].map((row) => (
            <div className="flex items-center gap-3" key={row}>
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-24 max-w-full" />
                <Skeleton className="h-3 w-44 max-w-full" />
              </div>
              <Skeleton className="h-8 w-24" />
            </div>
          ))}
        </div>
      ) : methodsQuery.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground text-sm">
            {errorMessage(methodsQuery.error)}
          </p>
          <Button
            onClick={() => void methodsQuery.refetch()}
            type="button"
            variant="outline"
          >
            Try again
          </Button>
        </div>
      ) : (
        <ul className="divide-y divide-border border-border border-t">
          {methods.map((method) => {
            const providerLabel = signInProviderLabel(method.provider)
            const soleConnected = method.connected && connectedCount === 1
            const rowError = method.connected
              ? undefined
              : rowErrors[method.provider]

            return (
              <li
                className="flex flex-col items-start gap-3 py-4 sm:flex-row sm:items-center"
                key={method.provider}
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-sm">{providerLabel}</p>
                  <p className="wrap-anywhere text-muted-foreground text-sm">
                    {methodAddress(method)}
                  </p>
                  {rowError ? (
                    <p className="mt-1 text-destructive text-sm" role="alert">
                      {rowError}
                    </p>
                  ) : null}
                  {soleConnected ? (
                    <>
                      <Badge className="mt-2 h-auto max-w-full whitespace-normal">
                        {ONLY_SIGN_IN_METHOD_PILL}
                      </Badge>
                      <p className="mt-3 border-border border-t pt-3 text-muted-foreground text-xs">
                        {onlySignInMethodReason(method.provider)}
                      </p>
                    </>
                  ) : null}
                </div>
                {method.connected ? (
                  soleConnected ? null : (
                    <Button
                      className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-center"
                      disabled={pendingProvider === method.provider}
                      onClick={() => {
                        setConfirming({ method, connectedCount })
                        setConfirmOpen(true)
                      }}
                      type="button"
                      variant="outline"
                    >
                      Disconnect {providerLabel}
                    </Button>
                  )
                ) : (
                  <Button
                    className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-center"
                    disabled={pendingProvider === method.provider}
                    onClick={() =>
                      method.provider === "email"
                        ? setEmailDialogOpen(true)
                        : void connect(method.provider)
                    }
                    type="button"
                    variant="outline"
                  >
                    Connect {providerLabel}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {refusal && (
        <p className="mt-4 text-destructive text-sm" role="alert">
          {refusal}
        </p>
      )}

      <EmailMethodDialog
        onConnected={() => {
          void queryClient.invalidateQueries({
            queryKey: getGetV1MeSignInMethodsQueryKey(),
          })
        }}
        onOpenChange={setEmailDialogOpen}
        open={emailDialogOpen}
      />

      <Dialog
        onOpenChange={setConfirmOpen}
        onOpenChangeComplete={(open) => {
          if (!open) {
            setConfirming(null)
          }
        }}
        open={confirmOpen}
      >
        <DialogContent className="overflow-y-auto max-sm:w-[calc(100%-24px)] max-sm:[&>[data-slot=dialog-close]]:top-[8px] max-sm:[&>[data-slot=dialog-close]]:right-[8px] max-sm:[&>[data-slot=dialog-close]]:size-[44px] max-sm:[&>[data-slot=dialog-close]]:min-h-0 max-sm:[&>[data-slot=dialog-close]]:min-w-0">
          <DialogHeader className="max-sm:p-[12px] max-sm:pr-[12px]">
            <DialogTitle className="max-sm:min-h-[44px] max-sm:pr-[52px]">
              {confirming
                ? disconnectSignInMethodTitle(confirming.method.provider)
                : "Disconnect?"}
            </DialogTitle>
            <DialogDescription>
              {disconnectSignInMethodDescription(
                confirming?.connectedCount ?? 0
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="max-sm:p-[12px]">
            <Button
              onClick={() => setConfirmOpen(false)}
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button
              className="h-auto min-h-11 whitespace-normal py-2 max-sm:px-[12px]"
              onClick={() => {
                if (confirming) {
                  void disconnect(confirming.method)
                }
              }}
              type="button"
              variant="destructive"
            >
              {confirming
                ? `Disconnect ${signInProviderLabel(confirming.method.provider)}`
                : "Disconnect"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}
