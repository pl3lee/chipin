import { useIsMutating, useQueryClient } from "@tanstack/react-query"
import { type ReactElement, useRef, useState } from "react"
import { toast } from "sonner"
import { Money } from "~/components/money"
import { Button } from "~/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog"
import { errorMessage } from "~/features/shell/error-message"
import { useDeleteV1RecurringByScheduleId } from "~/generated/api/client"

import { formatScheduleDate } from "./recurring"

type ScheduleSummary = {
  amountMinor: number
  currency: string
  description: string
  id: string
  nextDate?: string
}

const stopMutationKey = ["stop-recurring-schedule"]

export function StopRecurringDialog({
  active = true,
  schedule,
  trigger,
}: {
  active?: boolean
  schedule: ScheduleSummary
  trigger: ReactElement
}) {
  const queryClient = useQueryClient()
  const stopSchedule = useDeleteV1RecurringByScheduleId({
    mutation: { mutationKey: stopMutationKey },
  })
  const stopping = useIsMutating({ mutationKey: stopMutationKey }) > 0
  const submitting = useRef(false)
  const keepSchedule = useRef<HTMLButtonElement>(null)
  const [selected, setSelected] = useState(schedule)
  const [open, setOpen] = useState(false)

  if (!active && open) {
    setOpen(false)
  }

  const stop = async () => {
    if (!active || !open || stopping || submitting.current) return

    submitting.current = true
    setOpen(false)
    try {
      await stopSchedule.mutateAsync({ scheduleId: selected.id })
      await queryClient.invalidateQueries()
      toast.success(
        `Stopped repeating "${selected.description || "this expense"}".`
      )
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      submitting.current = false
    }
  }

  return (
    <Dialog
      onOpenChange={(next) => {
        if (next) {
          if (!active || stopping || submitting.current) return
          setSelected(schedule)
        }
        setOpen(next)
      }}
      open={active && open}
    >
      <DialogTrigger disabled={!active || stopping} render={trigger} />
      <DialogContent
        className="wrap-anywhere overflow-y-auto"
        initialFocus={keepSchedule}
      >
        <DialogHeader>
          <DialogTitle>
            Stop repeating {selected.description || "this expense"}?
          </DialogTitle>
          <DialogDescription>
            Past expenses will stay in your ledger.
          </DialogDescription>
          <p className="mt-2">
            <Money
              amountMinor={selected.amountMinor}
              currency={selected.currency}
              tone="ink"
            />
          </p>
          {selected.nextDate ? (
            <p>Next entry on {formatScheduleDate(selected.nextDate)}</p>
          ) : null}
        </DialogHeader>
        <DialogFooter>
          <Button
            className="h-auto min-h-11 whitespace-normal"
            onClick={() => setOpen(false)}
            ref={keepSchedule}
            type="button"
            variant="outline"
          >
            Keep schedule
          </Button>
          <Button
            className="h-auto min-h-11 whitespace-normal"
            disabled={stopping}
            onClick={() => void stop()}
            type="button"
            variant="destructive"
          >
            Stop future entries
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
