import { displayName, midSentenceName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeftRight, ArrowRight, RotateCcw, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog"
import { Button } from "~/components/ui/button"
import {
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet"
import { Skeleton } from "~/components/ui/skeleton"
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1ConversionsByConversionId,
  useGetV1ConversionsByConversionId,
  useGetV1Groups,
  usePostV1ConversionsByConversionIdRestore,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

import { conversionTitle, convertedOnLabel, ratesDateLabel } from "./conversion"

export type ConversionDetailProps = {
  conversionId: string
  meId: string
  onClose: () => void
}

export function ConversionDetail({
  conversionId,
  meId,
  onClose,
}: ConversionDetailProps) {
  const queryClient = useQueryClient()
  const query = useGetV1ConversionsByConversionId(conversionId)
  const groupsQuery = useGetV1Groups({ include_archived: true })
  const remove = useDeleteV1ConversionsByConversionId()
  const restore = usePostV1ConversionsByConversionIdRestore()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const conversion = successData(query.data?.data)

  if (query.isLoading) {
    return (
      <div className="space-y-4 p-5">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  if (!conversion) {
    return (
      <div className="p-6">
        <SheetTitle>Conversion not found</SheetTitle>
        <SheetDescription>
          It may have been removed, or you no longer have access.
        </SheetDescription>
        <Button className="mt-4" onClick={onClose} variant="outline">
          Close
        </Button>
      </div>
    )
  }

  const legs = conversion.legs ?? []
  const other = legs.find((leg) => leg.person.id !== meId)?.person ?? null
  const groupName =
    (successData(groupsQuery.data?.data)?.groups ?? []).find(
      (group) => group.id === conversion.group_id
    )?.name ?? null
  const deleted = conversion.deleted_at !== null
  const scopeLabel = conversion.group_id
    ? (groupName ?? "Group")
    : other
      ? `With ${displayName(other, meId)}`
      : "Direct balance"

  const undo = async () => {
    setConfirmOpen(false)
    try {
      await remove.mutateAsync({ conversionId: conversion.id })
      await queryClient.invalidateQueries()
      toast.success("Conversion undone.", {
        action: {
          label: "Undo",
          onClick: () => {
            void keep()
          },
        },
      })
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }

  const keep = async () => {
    try {
      await restore.mutateAsync({ conversionId: conversion.id })
      await queryClient.invalidateQueries()
      toast.success("Conversion restored.")
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="shrink-0 gap-2 border-border border-b px-5 py-4">
        <div className="flex items-start gap-3 pr-8">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-muted text-muted-foreground">
            <ArrowLeftRight className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <SheetTitle className="truncate text-xl">
              {conversionTitle(conversion.currency)}
            </SheetTitle>
            <SheetDescription className="truncate">
              {scopeLabel}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {deleted ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive text-sm">
            This conversion is undone.
          </div>
        ) : null}

        <ul className="divide-y divide-border/70">
          {legs.map((leg) => (
            <li className="flex items-center gap-3 py-2.5" key={leg.person.id}>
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
                        <span className="text-muted-foreground">{" · "}</span>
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
          Rates of {ratesDateLabel(conversion.rates_date)}. Converted by{" "}
          {midSentenceName(conversion.created_by, meId)} on{" "}
          {convertedOnLabel(conversion.created_at)}.
        </p>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 border-border border-t px-5 py-3">
        {deleted ? (
          <Button
            disabled={restore.isPending}
            onClick={() => void keep()}
            size="sm"
          >
            <RotateCcw />
            Restore
          </Button>
        ) : (
          <Button
            disabled={remove.isPending}
            onClick={() => setConfirmOpen(true)}
            size="sm"
            variant="destructive"
          >
            <Trash2 />
            Delete
          </Button>
        )}
      </div>

      <AlertDialog onOpenChange={setConfirmOpen} open={confirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Undo this conversion?</AlertDialogTitle>
            <AlertDialogDescription>
              Every balance goes back to the currencies it had before. It stays
              in your history as undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              onClick={() => void undo()}
              variant="destructive"
            >
              Undo conversion
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
