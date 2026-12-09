import { Loader2 } from "lucide-react"

import { Button } from "~/components/ui/button"
import { DialogFooter } from "~/components/ui/dialog"

export type EditorFooterProps = {
  draftMode?: boolean
  editing: boolean
  error: string | null
  onSave: (mode: "close" | "another") => void
  saving: boolean
}

export function EditorFooter({
  draftMode,
  editing,
  error,
  onSave,
  saving,
}: EditorFooterProps) {
  return (
    <DialogFooter className="shrink-0 flex-row items-center justify-end gap-2 bg-card px-5 py-3 sm:px-6">
      {error ? (
        <p className="mr-auto text-destructive text-sm">{error}</p>
      ) : null}
      {editing || draftMode ? null : (
        <Button onClick={() => onSave("another")} type="button" variant="ghost">
          Save &amp; add another
        </Button>
      )}
      <Button disabled={saving} onClick={() => onSave("close")} type="button">
        {saving ? <Loader2 className="animate-spin" /> : null}
        {draftMode ? "Save draft" : "Save"}
      </Button>
    </DialogFooter>
  )
}
