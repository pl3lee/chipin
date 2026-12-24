import type { FieldError } from "@chipin/core/expense-editor"
import { Loader2 } from "lucide-react"

import { Button } from "~/components/ui/button"
import { DialogFooter } from "~/components/ui/dialog"

export type EditorFooterProps = {
  addPersonPending: boolean
  allocationErrors: FieldError[]
  editing: boolean
  onSave: (mode: "close" | "another") => void
  saving: boolean
}

export function EditorFooter({
  addPersonPending,
  allocationErrors,
  editing,
  onSave,
  saving,
}: EditorFooterProps) {
  const waiting = saving || addPersonPending

  return (
    <DialogFooter className="shrink-0 flex-row flex-wrap items-center justify-end gap-2 bg-card px-5 py-3 sm:px-6">
      {allocationErrors.length > 0 ? (
        <ul
          className="basis-full text-destructive text-xs"
          id="expense-save-errors"
        >
          {allocationErrors.map(({ field, message }) => (
            <li key={field}>{message}</li>
          ))}
        </ul>
      ) : null}
      {editing ? null : (
        <Button
          className="px-3"
          aria-describedby={
            allocationErrors.length ? "expense-save-errors" : undefined
          }
          disabled={waiting}
          onClick={() => onSave("another")}
          size="sm"
          type="button"
          variant="ghost"
        >
          Save &amp; add another
        </Button>
      )}
      <Button
        className="min-w-20 flex-1 sm:flex-none"
        aria-describedby={
          allocationErrors.length ? "expense-save-errors" : undefined
        }
        disabled={waiting}
        onClick={() => onSave("close")}
        type="button"
      >
        {saving ? <Loader2 className="animate-spin" /> : null}
        Save
      </Button>
    </DialogFooter>
  )
}
