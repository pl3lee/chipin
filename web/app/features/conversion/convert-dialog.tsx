import { conversionPreviewNote } from "@chipin/core/conversion"
import { todayISO } from "@chipin/core/date"
import { displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Loader2 } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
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
  useGetV1ConversionsPreview,
  usePostV1Conversions,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"

import {
  type ConversionScope,
  conversionRatesSentence,
  conversionScopeParams,
  conversionScopeTitle,
} from "./conversion"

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
      await queryClient.invalidateQueries()
      if (!created) {
        return
      }

      toast.success(`Balances converted to ${created.currency}.`, {
        action: {
          label: "Undo",
          onClick: () => {
            void undo(created.id)
          },
        },
      })
    } catch (caught) {
      setError(errorMessage(caught))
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
          <DialogTitle>{conversionScopeTitle(scope)}</DialogTitle>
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
            <p className="text-destructive text-sm" role="alert">
              {previewError}
            </p>
          ) : previewBody ? (
            <>
              <p className="text-muted-foreground text-sm">
                {conversionPreviewNote}
              </p>
              <ul className="divide-y divide-border/70">
                {(previewBody.legs ?? []).map((leg) => (
                  <li
                    className="flex items-center gap-3 py-2.5"
                    key={leg.person.id}
                  >
                    <PersonAvatar
                      id={leg.person.id}
                      isPlaceholder={leg.person.is_placeholder}
                      name={leg.person.name}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-sm">
                        {displayName(leg.person, meId)}
                      </span>
                      <span className="block truncate text-xs">
                        {(leg.from ?? []).map((amount, index) => (
                          <span key={amount.currency}>
                            {index > 0 ? (
                              <span className="text-muted-foreground">
                                {" · "}
                              </span>
                            ) : null}
                            <Money
                              amountMinor={amount.amount_minor}
                              currency={amount.currency}
                              tone="muted"
                            />
                          </span>
                        ))}
                      </span>
                    </span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                    <Money
                      amountMinor={leg.to.amount_minor}
                      className="shrink-0 font-medium text-sm"
                      currency={leg.to.currency}
                    />
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground text-xs">
                {conversionRatesSentence(target, previewBody.rates_date)}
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
