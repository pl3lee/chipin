import type {
  CreateReportRequestBody,
  CreateReportRequestBodyKind,
  CreateReportRequestBodyReason,
} from "@chipin/core/generated/model"
import { useRef, useState } from "react"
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
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Textarea } from "~/components/ui/textarea"
import { errorMessage } from "~/features/shell/error-message"
import { usePostV1Reports } from "~/generated/api/client"

const reasons: ReadonlyArray<{
  value: CreateReportRequestBodyReason
  label: string
}> = [
  { value: "spam", label: "Spam" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "hate", label: "Hate speech" },
  { value: "sexual", label: "Sexual content" },
  { value: "violence", label: "Violence or threats" },
  { value: "other", label: "Something else" },
]

export function ReportDialog({
  open,
  onOpenChange,
  kind,
  targetId,
  title,
  reportedName,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: CreateReportRequestBodyKind
  targetId: string
  title: string
  reportedName?: string
}) {
  const [reason, setReason] = useState<CreateReportRequestBodyReason | "">("")
  const [details, setDetails] = useState("")
  const [error, setError] = useState("")
  const [discardOpen, setDiscardOpen] = useState(false)
  const submitting = useRef(false)
  const report = usePostV1Reports()

  const close = () => {
    setDiscardOpen(false)
    setReason("")
    setDetails("")
    setError("")
    onOpenChange(false)
  }

  const attemptClose = () => {
    if (submitting.current) return
    if (reason || details) {
      setDiscardOpen(true)
      return
    }
    close()
  }

  const submit = async () => {
    if (!reason || submitting.current || discardOpen) return
    submitting.current = true
    setError("")
    const body: CreateReportRequestBody = {
      kind,
      target_id: targetId,
      reason,
      ...(details.trim() ? { details: details.trim() } : {}),
    }
    try {
      await report.mutateAsync({ data: body })
      close()
      toast.success("Report sent. Thanks for telling us.")
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      submitting.current = false
    }
  }
  return (
    <Dialog
      onOpenChange={(nextOpen, event) => {
        if (nextOpen) {
          onOpenChange(true)
        } else {
          event.cancel()
          attemptClose()
        }
      }}
      open={open}
    >
      <DialogContent showCloseButton={!report.isPending}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 px-6">
          <fieldset className="space-y-2" disabled={report.isPending}>
            <legend className="font-medium">Why are you reporting this?</legend>
            {reasons.map((item) => (
              <label className="flex items-center gap-2" key={item.value}>
                <input
                  checked={reason === item.value}
                  name="report-reason"
                  onChange={() => setReason(item.value)}
                  type="radio"
                  value={item.value}
                />
                {item.label}
              </label>
            ))}
          </fieldset>
          <label className="block space-y-2" htmlFor="report-details">
            Anything else we should know?
            <Textarea
              disabled={report.isPending}
              id="report-details"
              maxLength={1000}
              onChange={(event) => setDetails(event.target.value)}
              value={details}
            />
          </label>
          <p className="text-muted-foreground text-xs">
            The people who run this ChipIn server read every report.{" "}
            {reportedName
              ? `${reportedName} won't know you reported this.`
              : "Nobody is told who reported it."}
          </p>
        </DialogBody>
        <DialogFooter className="px-6 pb-6">
          <div className="flex w-full flex-col gap-2">
            <p aria-live="polite" className="text-destructive text-sm">
              {error}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                disabled={report.isPending}
                onClick={attemptClose}
                variant="outline"
              >
                Cancel
              </Button>
              <Button disabled={!reason || report.isPending} onClick={submit}>
                {report.isPending ? "Sending…" : "Send report"}
              </Button>
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
      <AlertDialog onOpenChange={setDiscardOpen} open={open && discardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this report?</AlertDialogTitle>
            <AlertDialogDescription>
              Your reason and any details you entered will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={close}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}
