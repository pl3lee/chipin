import {
  conversionPreviewNote,
  conversionRateText,
} from "@chipin/core/conversion"
import { todayISO } from "@chipin/core/date"
import { isRetryableError } from "@chipin/core/errors"
import { useQueries, useQueryClient } from "@tanstack/react-query"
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
  getGetV1FxRatesQueryOptions,
  getV1Expenses,
  useGetV1ConversionsPreview,
  usePostV1Conversions,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"

import {
  type ConversionScope,
  conversionScopeParams,
  conversionScopeTitle,
  ratesDayLabel,
} from "./conversion"
import { ConversionLegCard } from "./conversion-leg-card"

export type ConvertDialogProps = {
  defaultCurrency: string
  meId: string
  onClose: () => void
  open: boolean
  scope: ConversionScope
}

type Step = "currency" | "preview"

export function ConvertDialog({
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
  const convert = usePostV1Conversions()

  useEffect(() => {
    if (open) {
      setStep("currency")
      setTarget(defaultCurrency)
      setError(null)
    }
  }, [defaultCurrency, open])

  const preview = useGetV1ConversionsPreview(
    conversionScopeParams(scope, target),
    { query: { enabled: open && step === "preview", retry: false } }
  )
  const previewBody = successData(preview.data?.data)
  const previewError = preview.isError ? errorMessage(preview.error) : null
  const sourceCurrencies = [
    ...new Set(
      (previewBody?.legs ?? [])
        .flatMap((leg) => (leg.from ?? []).map((part) => part.currency))
        .filter((code) => code !== target)
    ),
  ]
  const rateQueries = useQueries({
    queries: sourceCurrencies.map((base) =>
      getGetV1FxRatesQueryOptions(
        { base },
        {
          query: {
            enabled: previewBody !== null,
            staleTime: 12 * 60 * 60 * 1000,
          },
        }
      )
    ),
  })
  const rateLines = previewBody
    ? sourceCurrencies.flatMap((source, index) => {
        const rate = successData(rateQueries[index]?.data?.data)?.rates?.[
          target
        ]
        const text = rate ? conversionRateText(source, target, rate) : null
        return text
          ? [`${text} · ${ratesDayLabel(previewBody.rates_date)}`]
          : []
      })
    : []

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
      const previewKey = getGetV1ConversionsPreviewQueryKey(
        conversionScopeParams(scope, target)
      )[0]
      await queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== previewKey,
      })
      if (!created) {
        return
      }

      toast.success(`Balances are in ${created.currency}.`, {
        action: {
          label: "Undo",
          onClick: () => {
            void undo(created.id)
          },
        },
        cancel: {
          label: "View",
          onClick: () => {
            void view(created.id)
          },
        },
      })
    } catch (caught) {
      setError(errorMessage(caught))
    }
  }

  const view = async (conversionId: string) => {
    try {
      const response = await getV1Expenses({
        kind: "conversion",
        ...("personId" in scope
          ? { person_id: scope.personId }
          : { group_id: scope.groupId }),
      })
      const expense = (successData(response.data)?.expenses ?? []).find(
        (row) => row.conversion_id === conversionId
      )
      if (!expense) {
        throw new Error("Conversion not found.")
      }
      const params = new URLSearchParams(location.search)
      params.set("expense", expense.id)
      navigate(`${location.pathname}?${params.toString()}`, {
        preventScrollReset: true,
      })
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }

  const undo = async (conversionId: string) => {
    try {
      await deleteV1ConversionsByConversionId(conversionId)
      await queryClient.invalidateQueries()
      toast.success("Conversion undone.")
    } catch (caught) {
      toast.error(errorMessage(caught))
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
          {step === "currency" ? (
            <div className="space-y-1">
              <span className="block text-muted-foreground text-xs">
                Target currency
              </span>
              <CurrencyCombobox
                label="Target currency"
                onChange={setTarget}
                value={target}
              />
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
                {"personId" in scope
                  ? `After converting, your balance with ${scope.name} is in ${target}`
                  : `After converting, this group holds ${target}`}
              </p>
              <div className="flex items-start gap-2 rounded-md border border-owed/30 bg-accent px-3 py-2 text-accent-foreground text-sm">
                <Info className="mt-0.5 size-4 shrink-0" />
                <span>{conversionPreviewNote}</span>
              </div>
              <div className="space-y-3">
                {(previewBody.legs ?? []).map((leg) => (
                  <ConversionLegCard
                    key={leg.person.id}
                    leg={leg}
                    meId={meId}
                    scope={
                      "personId" in scope
                        ? { friendName: scope.name, kind: "direct" }
                        : { kind: "group" }
                    }
                  />
                ))}
              </div>
              {rateLines.map((line) => (
                <p className="font-mono text-xs" key={line}>
                  {line}
                </p>
              ))}
              <p className="text-muted-foreground text-xs">
                {"personId" in scope
                  ? `The conversion is listed in your activity with ${scope.name}, and it can be undone there.`
                  : "The conversion is listed in the group's activity, and it can be undone there."}
              </p>
            </>
          ) : null}

          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 flex-row justify-end border-border border-t px-5 py-3">
          {step === "currency" ? (
            <>
              <Button onClick={onClose} type="button" variant="outline">
                Cancel
              </Button>
              <Button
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
                  convert.isPending ||
                  preview.isLoading ||
                  previewError !== null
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
