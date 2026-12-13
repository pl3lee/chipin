import { TOAST_MS } from "@chipin/core/toast"
import { Undo2 } from "lucide-react"
import { toast } from "sonner"

export type ExpenseSaveToastOptions = {
  message: string
  onUndo: () => void
  onView: () => void
}

const actionClass =
  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-medium text-[13px] hover:bg-background/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-background/70"

const ExpenseSaveToast = ({
  message,
  onUndo,
  onView,
}: ExpenseSaveToastOptions) => (
  <div className="flex w-[var(--width)] max-w-[calc(100vw-2rem)] items-center gap-1 rounded-[10px] bg-foreground py-2 pr-2 pl-4 text-background shadow-lg">
    <p className="min-w-0 flex-1 truncate text-[13px] leading-5">{message}</p>
    <button className={actionClass} onClick={onUndo} type="button">
      <Undo2 aria-hidden className="size-4" />
      Undo
    </button>
    <button className={actionClass} onClick={onView} type="button">
      View
    </button>
  </div>
)

export const showExpenseSaveToast = (options: ExpenseSaveToastOptions) => {
  toast.custom(() => <ExpenseSaveToast {...options} />, {
    duration: TOAST_MS,
  })
}
