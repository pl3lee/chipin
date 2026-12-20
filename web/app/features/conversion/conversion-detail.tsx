import {
  type ConversionLegScope,
  visibleConversionLegs,
} from "@chipin/core/conversion"
import { displayName, midSentenceName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeftRight, RotateCcw, Undo2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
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
import { ConversionLegCard } from "./conversion-leg-card"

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
  const legScope: ConversionLegScope =
    conversion.group_id === null && other
      ? { friendName: displayName(other, meId), kind: "direct" }
      : { kind: "group" }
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
      toast.error(`Could not undo the conversion. ${errorMessage(caught)}`)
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

        <div className="divide-y divide-border/70 overflow-hidden rounded-[10px] border border-border bg-card">
          {visibleConversionLegs(legs, meId, legScope).map((leg) => (
            <ConversionLegCard
              detail
              key={leg.person.id}
              leg={leg}
              meId={meId}
              scope={legScope}
            />
          ))}
        </div>

        <div className="space-y-1 text-sm">
          <p className="font-medium">
            Rates of{" "}
            <time dateTime={conversion.rates_date}>
              {ratesDateLabel(conversion.rates_date)}
            </time>
            .
          </p>
          <p className="text-muted-foreground">
            Converted by {midSentenceName(conversion.created_by, meId)} on{" "}
            {convertedOnLabel(conversion.created_at)}.
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 border-border border-t px-5 py-3">
        {deleted ? (
          <Button
            className="min-h-11"
            disabled={restore.isPending}
            onClick={() => void keep()}
            size="sm"
          >
            <RotateCcw />
            Restore
          </Button>
        ) : (
          <Button
            className="min-h-11"
            disabled={remove.isPending}
            onClick={() => setConfirmOpen(true)}
            size="sm"
            variant="destructive"
          >
            <Undo2 />
            Undo conversion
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
