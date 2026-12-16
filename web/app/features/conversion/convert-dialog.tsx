import {
  balancesAlreadyInCurrency,
  type ConversionLegScope,
  conversionAlreadyInCurrencyNotice,
  conversionHeading,
  conversionPreviewNote,
  conversionRateLine,
  conversionToastMessage,
  visibleConversionLegs,
} from "@chipin/core/conversion"
import { todayISO } from "@chipin/core/date"
import { isRetryableError } from "@chipin/core/errors"
import type { MoneyBody } from "@chipin/core/generated/model"
import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { Info, Loader2 } from "lucide-react"
import { useEffect, useState } from "react"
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
  useGetV1ConversionsPreview,
  usePostV1Conversions,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"

import {
  type ConversionScope,
  conversionScopeParams,
  conversionScopeTitle,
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

type Step = "currency" | "preview"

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
  const [error, setError] = useState<string | null>(null)
  const convert = usePostV1Conversions({
    mutation: { networkMode: "always" },
  })

  useEffect(() => {
    if (open) {
      setStep("currency")
      setTarget(defaultCurrency)
      setError(null)
    }
  }, [defaultCurrency, open])

  const alreadyInCurrency = balancesAlreadyInCurrency(balances, target)
  const visibleStep: Step = alreadyInCurrency ? "currency" : step
  const preview = useGetV1ConversionsPreview(
    conversionScopeParams(scope, target),
    {
      query: {
        enabled: open && step === "preview" && !alreadyInCurrency,
        networkMode: "always",
        retry: false,
      },
    }
  )
  const previewBody = successData(preview.data?.data)
  const previewError = preview.isError ? errorMessage(preview.error) : null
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

  const confirm = async () => {
    setError(null)
    try {
      const date = todayISO()
      const response = await convert.mutateAsync({
        data:
          "personId" in scope
            ? { currency: target, date, person_id: scope.personId }
            : { currency: target, date, group_id: scope.groupId },
      })
      const created = successData(response.data)
      onClose()
      const previewPrefix = getGetV1ConversionsPreviewQueryKey(
        conversionScopeParams(scope, target)
      )[0]
      forgetConsumedPreview(queryClient, previewPrefix)
      if (!created) {
        return
      }

      toast.success(conversionToastMessage(created.currency), {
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
      setError(errorMessage(caught))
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
    <Dialog onOpenChange={(next) => !next && onClose()} open={open}>
      <DialogContent
        className="flex max-h-[min(92svh,760px)] flex-col gap-0 overflow-hidden p-0"
        onKeyDown={stopHotkeyPropagation}
      >
        <DialogHeader className="shrink-0 border-border border-b px-5 py-4">
          <DialogTitle>{conversionScopeTitle(target)}</DialogTitle>
          <DialogDescription className="truncate">
            {scope.name}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {visibleStep === "currency" ? (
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
              {alreadyInCurrency ? (
                <div className="flex items-start gap-2 rounded-md border border-accent-foreground/30 bg-accent px-3 py-2 text-accent-foreground text-sm">
                  <Info className="mt-0.5 size-4 shrink-0" />
                  <span>{conversionAlreadyInCurrencyNotice(target)}</span>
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
                <span>{conversionPreviewNote}</span>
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
                <p className="font-mono text-xs" key={line}>
                  {line}
                </p>
              ))}
            </>
          ) : null}

          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 flex-col border-border border-t px-5 py-3 sm:flex-col">
          <div className="flex flex-row flex-wrap justify-end gap-2">
            {visibleStep === "currency" ? (
              <>
                <Button onClick={onClose} type="button" variant="outline">
                  Cancel
                </Button>
                <Button
                  disabled={alreadyInCurrency}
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
                  onClick={() => {
                    setStep("currency")
                    setError(null)
                  }}
                  type="button"
                  variant="outline"
                >
                  Change currency
                </Button>
                <Button
                  disabled={
                    alreadyInCurrency ||
                    convert.isPending ||
                    preview.isLoading ||
                    previewError !== null ||
                    !preview.isSuccess ||
                    preview.fetchStatus !== "idle"
                  }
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
