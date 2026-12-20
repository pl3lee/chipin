import {
  balancesAlreadyInCurrency,
  type ConversionLegScope,
  canConvertBalances,
  conversionAlreadyInCurrencyNotice,
  conversionHeading,
  conversionPreviewNote,
  conversionRateLine,
  conversionToastMessage,
  debtBalances,
  visibleConversionLegs,
} from "@chipin/core/conversion"
import { todayISO } from "@chipin/core/date"
import { isRetryableError } from "@chipin/core/errors"
import type { MoneyBody } from "@chipin/core/generated/model"
import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { Info, Loader2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { toast } from "sonner"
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
import { CurrencyCombobox } from "~/features/settings/currency-combobox"
import { errorMessage } from "~/features/shell/error-message"
import {
  deleteV1ConversionsByConversionId,
  getGetV1ConversionsPreviewQueryKey,
  getGetV1FriendsByPersonIdBalanceQueryKey,
  getGetV1GroupsByGroupIdBalancesQueryKey,
  getV1FriendsByPersonIdBalance,
  getV1GroupsByGroupIdBalances,
  useGetV1ConversionsPreview,
  usePostV1Conversions,
} from "~/generated/api/client"
import { isErrorModel, successData } from "~/lib/api-response"
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"
import { ApiError } from "~/lib/orval-fetch"

import {
  type ConversionScope,
  conversionFailureOutcome,
  conversionScopeParams,
  conversionScopeTitle,
  refreshConversionRecovery,
} from "./conversion"
import { ConversionLegCard } from "./conversion-leg-card"

export type ConvertDialogProps = {
  balances: readonly MoneyBody[]
  defaultCurrency: string
  meId: string
  onClose: () => void
  open: boolean
  scope: ConversionScope
}

type Step = "currency" | "preview" | "recovered"
type Failure = {
  message: string
  outcome: "unsent" | "unknown"
  scopeId: string
  target: string
}

const unresolvedConversions = new WeakMap<QueryClient, Map<string, Failure>>()

const forgetConsumedPreview = (
  queryClient: QueryClient,
  previewPrefix: string
) => {
  queryClient.removeQueries({ queryKey: [previewPrefix] })
  void queryClient.invalidateQueries()
}

export function ConvertDialog({
  balances,
  defaultCurrency,
  meId,
  onClose,
  open,
  scope,
}: ConvertDialogProps) {
  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>("currency")
  const [target, setTarget] = useState(defaultCurrency)
  const [failure, setFailure] = useState<Failure | null>(null)
  const submitting = useRef(false)
  const [recovering, setRecovering] = useState(false)
  const [recoveryError, setRecoveryError] = useState<string | null>(null)
  const scopeId =
    "personId" in scope
      ? `${meId}:person:${scope.personId}`
      : `${meId}:group:${scope.groupId}`
  const activeFailure =
    unresolvedConversions.get(queryClient)?.get(scopeId) ??
    (failure?.scopeId === scopeId ? failure : null)
  const unknown = activeFailure?.outcome === "unknown"
  const currency = activeFailure?.target ?? target
  const convert = usePostV1Conversions({
    mutation: { networkMode: "always", retry: false },
  })

  useEffect(() => {
    if (open) {
      setStep("currency")
      setTarget(defaultCurrency)
      setRecoveryError(null)
    }
  }, [defaultCurrency, open])

  const alreadyInCurrency = balancesAlreadyInCurrency(balances, currency)
  const noBalances = !canConvertBalances(balances)
  const canPreview = !alreadyInCurrency && !noBalances
  const previewParams = conversionScopeParams(scope, currency)
  const visibleStep: Step = activeFailure
    ? "preview"
    : !canPreview
      ? "currency"
      : step
  const preview = useGetV1ConversionsPreview(previewParams, {
    query: {
      enabled: open && step === "preview" && canPreview && !activeFailure,
      networkMode: "always",
      retry: false,
      staleTime: 0,
    },
  })
  const previewBody = successData(preview.data?.data)
  const previewError = preview.isError ? errorMessage(preview.error) : null
  const missingRate =
    preview.error instanceof ApiError &&
    preview.error.status === 422 &&
    isErrorModel(preview.error.data) &&
    preview.error.data.key === "invalid_currency"
  const legScope: ConversionLegScope =
    "personId" in scope
      ? { friendName: scope.name, kind: "direct" }
      : { kind: "group" }
  const rateLines = previewBody
    ? (previewBody.rates ?? []).flatMap((rate) => {
        const line = conversionRateLine(rate, target)
        return line ? [line] : []
      })
    : []
  const allPreviewLegs = previewBody?.legs ?? []
  const previewLegs =
    allPreviewLegs.length === 2 &&
    meId !== "" &&
    allPreviewLegs.some((leg) => leg.person.id === meId)
      ? allPreviewLegs.filter((leg) => leg.person.id === meId)
      : visibleConversionLegs(allPreviewLegs, meId, legScope)

  const canConfirm =
    !activeFailure &&
    canPreview &&
    !convert.isPending &&
    preview.isSuccess &&
    !!previewBody &&
    preview.fetchStatus === "idle"

  const refreshPreview = async () => {
    if (!navigator.onLine) {
      return
    }
    setStep("preview")
    setTarget(currency)
    await preview.refetch()
    setFailure(null)
  }

  const refreshBalances = async () => {
    if ("personId" in scope) {
      const response = await getV1FriendsByPersonIdBalance(scope.personId)
      const body = successData(response.data)
      if (!body || (body.direct !== null && !Array.isArray(body.direct))) {
        return null
      }
      const queryKey = getGetV1FriendsByPersonIdBalanceQueryKey(scope.personId)
      await queryClient.cancelQueries({ exact: true, queryKey })
      queryClient.setQueryData(queryKey, response)
      return body.direct ?? []
    }

    const response = await getV1GroupsByGroupIdBalances(scope.groupId)
    const body = successData(response.data)
    if (!body || (body.debts !== null && !Array.isArray(body.debts))) {
      return null
    }
    const queryKey = getGetV1GroupsByGroupIdBalancesQueryKey(scope.groupId)
    await queryClient.cancelQueries({ exact: true, queryKey })
    queryClient.setQueryData(queryKey, response)
    return debtBalances(body.debts)
  }

  const acknowledgeLedger = async () => {
    if (submitting.current || !unknown) {
      return
    }
    submitting.current = true
    setRecovering(true)
    setRecoveryError(null)
    try {
      const outcome = await refreshConversionRecovery(
        currency,
        refreshBalances,
        async () => {
          await queryClient.cancelQueries({
            exact: true,
            queryKey: getGetV1ConversionsPreviewQueryKey(previewParams),
          })
          const result = await preview.refetch()
          return result.isSuccess && !!successData(result.data?.data)
        }
      )
      if (outcome === "failed") {
        setRecoveryError("Couldn’t refresh the conversion. Try again.")
        return
      }
      unresolvedConversions.get(queryClient)?.delete(scopeId)
      setTarget(currency)
      setStep(outcome === "refreshed" ? "recovered" : "currency")
      setFailure(null)
    } catch (caught) {
      setRecoveryError(`Couldn’t refresh the balances. ${errorMessage(caught)}`)
    } finally {
      submitting.current = false
      setRecovering(false)
    }
  }

  const confirm = async () => {
    if (!canConfirm || submitting.current) {
      return
    }
    if (!navigator.onLine) {
      setFailure({
        message: "Conversion wasn’t saved. Reconnect to refresh the preview.",
        outcome: "unsent",
        scopeId,
        target,
      })
      return
    }
    submitting.current = true
    try {
      const date = todayISO()
      const response = await convert.mutateAsync({
        data:
          "personId" in scope
            ? { currency: target, date, person_id: scope.personId }
            : { currency: target, date, group_id: scope.groupId },
      })
      const created = successData(response.data)
      if (typeof created?.id !== "string" || !created.id) {
        throw new Error(
          "Conversion response did not identify the saved record."
        )
      }
      onClose()
      const previewPrefix = getGetV1ConversionsPreviewQueryKey(
        conversionScopeParams(scope, target)
      )[0]
      forgetConsumedPreview(queryClient, previewPrefix)
      toast.success(conversionToastMessage(created.currency), {
        className:
          "data-[removed=true]:data-[swipe-out=false]:[transform:var(--y)]! data-[removed=true]:data-[swipe-out=false]:pointer-events-auto!",
        closeButton: true,
        duration: Number.POSITIVE_INFINITY,
        action: {
          label: "Undo",
          onClick: () => {
            void undo(created.id)
          },
        },
        cancel: {
          label: "View",
          onClick: () => view(created.id),
        },
      })
    } catch (caught) {
      const status =
        caught instanceof ApiError && isErrorModel(caught.data)
          ? caught.status
          : undefined
      const outcome = conversionFailureOutcome(status)
      const result: Failure = {
        message:
          outcome === "unsent"
            ? `Conversion wasn’t saved. ${errorMessage(caught)}`
            : "ChipIn couldn’t confirm whether the conversion was saved. Check the ledger for a conversion before continuing.",
        outcome,
        scopeId,
        target,
      }
      if (outcome === "unknown") {
        const unresolved =
          unresolvedConversions.get(queryClient) ?? new Map<string, Failure>()
        unresolved.set(scopeId, result)
        unresolvedConversions.set(queryClient, unresolved)
      }
      setFailure(result)
      void queryClient.invalidateQueries()
    } finally {
      submitting.current = false
    }
  }

  const view = (conversionId: string) => {
    const params = new URLSearchParams(location.search)
    params.delete("expense")
    params.set("conversion", conversionId)
    navigate(`${location.pathname}?${params.toString()}`, {
      preventScrollReset: true,
    })
  }

  const undo = async (conversionId: string) => {
    try {
      await deleteV1ConversionsByConversionId(conversionId)
      void queryClient.invalidateQueries()
      toast.success("Conversion undone.")
    } catch (caught) {
      toast.error(`Could not undo the conversion. ${errorMessage(caught)}`)
    }
  }

  return (
    <Dialog
      onOpenChange={(next) => !next && !submitting.current && onClose()}
      open={open}
    >
      <DialogContent
        className="flex max-h-[min(92svh,760px)] flex-col gap-0 overflow-hidden p-0"
        onKeyDown={stopHotkeyPropagation}
      >
        <DialogHeader className="shrink-0 border-border border-b py-4 pr-12 pl-5">
          <DialogTitle>{conversionScopeTitle(currency)}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">
            {"personId" in scope
              ? `Direct balances with ${scope.name}`
              : scope.name}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {activeFailure ? (
            <div className="space-y-2">
              <p className="text-destructive text-sm" role="alert">
                {activeFailure.message}
              </p>
              {recoveryError ? (
                <p className="text-destructive text-sm" role="status">
                  {recoveryError}
                </p>
              ) : null}
              {!unknown ? (
                <p className="text-muted-foreground text-sm">
                  You’ll confirm again before converting.
                </p>
              ) : null}
            </div>
          ) : visibleStep === "currency" ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <span className="block text-muted-foreground text-xs">
                  Target currency
                </span>
                <CurrencyCombobox
                  label="Target currency"
                  onChange={(next) => {
                    setTarget(next)
                    setStep("currency")
                  }}
                  value={target}
                />
              </div>
              {!canPreview ? (
                <div className="flex items-start gap-2 rounded-md border border-accent-foreground/30 bg-accent px-3 py-2 text-accent-foreground text-sm">
                  <Info className="mt-0.5 size-4 shrink-0" />
                  <span>
                    {noBalances
                      ? "There are no outstanding balances to convert."
                      : conversionAlreadyInCurrencyNotice(target)}
                  </span>
                </div>
              ) : null}
            </div>
          ) : preview.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full rounded-md" />
              <Skeleton className="h-12 w-full rounded-md" />
              <Skeleton className="h-12 w-full rounded-md" />
            </div>
          ) : previewError ? (
            <div className="space-y-3">
              <p className="text-destructive text-sm" role="alert">
                {previewError}
                {missingRate ? " Choose another currency to continue." : null}
              </p>
              {isRetryableError(preview.error) ? (
                <Button
                  onClick={() => void preview.refetch()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Retry
                </Button>
              ) : null}
            </div>
          ) : previewBody ? (
            <>
              <p className="font-medium text-base">
                {conversionHeading(legScope, target)}
              </p>
              <div className="flex items-start gap-2 rounded-md border border-accent-foreground/30 bg-accent px-3 py-2 text-accent-foreground text-sm">
                <Info className="mt-0.5 size-4 shrink-0" />
                <div>
                  {"groupId" in scope ? (
                    <p className="mb-1 font-medium">
                      After conversion, outstanding group balances will be in{" "}
                      {target}.
                    </p>
                  ) : null}
                  <p>{conversionPreviewNote}</p>
                </div>
              </div>
              <div className="divide-y divide-border/70">
                {previewLegs.map((leg) => (
                  <ConversionLegCard
                    key={leg.person.id}
                    leg={leg}
                    meId={meId}
                    scope={legScope}
                  />
                ))}
              </div>
              {rateLines.map((line) => (
                <p
                  className="font-mono text-sm [overflow-wrap:anywhere]"
                  key={line}
                >
                  {line}
                </p>
              ))}
            </>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 flex-col border-border border-t px-5 py-3 sm:flex-col">
          <div className="flex flex-row flex-wrap justify-end gap-2">
            {activeFailure ? (
              <>
                <Button
                  disabled={recovering}
                  onClick={onClose}
                  type="button"
                  variant="outline"
                >
                  Close
                </Button>
                {unknown ? (
                  <Button
                    disabled={recovering}
                    onClick={() => void acknowledgeLedger()}
                    type="button"
                  >
                    {recovering ? "Refreshing…" : "I checked the ledger"}
                  </Button>
                ) : canPreview ? (
                  <Button
                    disabled={preview.isFetching}
                    onClick={() => void refreshPreview()}
                    type="button"
                  >
                    Refresh preview
                  </Button>
                ) : null}
              </>
            ) : visibleStep === "currency" ? (
              <>
                <Button onClick={onClose} type="button" variant="outline">
                  Cancel
                </Button>
                <Button
                  disabled={!canPreview}
                  onClick={() => setStep("preview")}
                  type="button"
                  variant="default"
                >
                  Preview
                </Button>
              </>
            ) : (
              <>
                <Button
                  disabled={convert.isPending}
                  onClick={() => setStep("currency")}
                  type="button"
                  variant="outline"
                >
                  Change currency
                </Button>
                <Button
                  disabled={!canConfirm}
                  onClick={() => void confirm()}
                  type="button"
                >
                  {convert.isPending ? (
                    <Loader2 className="animate-spin" />
                  ) : null}
                  Convert to {target}
                </Button>
              </>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
