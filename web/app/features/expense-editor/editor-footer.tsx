import { Loader2 } from "lucide-react"

import { Button } from "~/components/ui/button"
import { DialogFooter } from "~/components/ui/dialog"

export type EditorFooterProps = {
  addPersonPending: boolean
  editing: boolean
  onSave: (mode: "close" | "another") => void
  saveReady: boolean
  saving: boolean
}

export function EditorFooter({
  addPersonPending,
  editing,
  onSave,
  saveReady,
  saving,
}: EditorFooterProps) {
  const waiting = saving || addPersonPending

  return (
    <DialogFooter className="shrink-0 flex-row items-center justify-end gap-2 bg-card px-5 py-3 sm:px-6">
      {editing ? null : (
        <Button
          className="px-3"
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
        disabled={waiting}
        onClick={() => onSave("close")}
        type="button"
        variant={saveReady ? "default" : "secondary"}
      >
        {saving ? <Loader2 className="animate-spin" /> : null}
        Save
      </Button>
    </DialogFooter>
  )
}
