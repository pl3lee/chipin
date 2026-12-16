import type {
  CreateReportRequestBody,
  CreateReportRequestBodyKind,
  CreateReportRequestBodyReason,
} from "@chipin/core/generated/model"
import { useState } from "react"
import { toast } from "sonner"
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
  const report = usePostV1Reports()
  const close = (nextOpen: boolean) => {
    if (!nextOpen) {
      setReason("")
      setDetails("")
      setError("")
    }
    onOpenChange(nextOpen)
  }
  const submit = async () => {
    if (!reason) return
    const body: CreateReportRequestBody = {
      kind,
      target_id: targetId,
      reason,
      ...(details.trim() ? { details: details.trim() } : {}),
    }
    try {
      await report.mutateAsync({ data: body })
      close(false)
      toast.success("Report sent. Thanks for telling us.")
      setReason("")
      setDetails("")
      setError("")
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }
  return (
    <Dialog onOpenChange={close} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 px-6">
          <fieldset className="space-y-2">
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
            <Button disabled={!reason || report.isPending} onClick={submit}>
              Send report
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
