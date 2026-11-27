import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"

export type ShortcutsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const shortcuts = [
  { keys: ["N"], label: "Add an expense" },
  { keys: ["S"], label: "Settle up" },
  { keys: ["G", "D"], label: "Go to home" },
  { keys: ["G", "A"], label: "Go to activity" },
  { keys: ["G", "E"], label: "Go to search" },
  { keys: ["/"], label: "Focus search" },
  { keys: ["?"], label: "Show these shortcuts" },
  { keys: ["Esc"], label: "Close the open layer" },
] as const

export function ShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            ChipIn is built to be used without reaching for the mouse.
          </DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-border border-border border-t">
          {shortcuts.map((shortcut) => (
            <div
              className="flex items-center justify-between gap-4 px-6 py-3"
              key={shortcut.label}
            >
              <dt className="text-muted-foreground text-sm">
                {shortcut.label}
              </dt>
              <dd className="flex gap-1">
                {shortcut.keys.map((key) => (
                  <kbd
                    className="inline-flex h-6 min-w-6 items-center justify-center rounded-sm border border-border bg-muted px-1.5 font-mono text-muted-foreground text-xs"
                    key={key}
                  >
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
