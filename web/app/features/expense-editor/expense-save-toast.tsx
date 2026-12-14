import type { SavedExpenseText } from "@chipin/core/expense-editor"
import { TOAST_MS } from "@chipin/core/toast"
import { Undo2 } from "lucide-react"
import { useRef } from "react"
import { toast } from "sonner"

export type ExpenseSaveToastOptions = {
  onUndo: () => void
  onView: () => void
  text: SavedExpenseText
}

const actionClass =
  "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium text-[13px] hover:bg-background/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-background/70"

const ExpenseSaveToast = ({
  id,
  onUndo,
  onView,
  text,
}: ExpenseSaveToastOptions & { id: number | string }) => {
  const running = useRef(false)

  // Dismissing first closes this toast only, and the ref keeps a click that
  // lands during the exit animation from running the other action.
  const run = (action: () => void) => {
    if (running.current) {
      return
    }
    running.current = true
    toast.dismiss(id)
    action()
  }

  return (
    <div className="flex w-[var(--width)] max-w-[calc(100vw-2rem)] items-center gap-1 rounded-[10px] bg-foreground py-1 pr-1 pl-4 text-background shadow-lg">
      <p className="min-w-0 flex-1 py-2 text-[13px] leading-5 [overflow-wrap:anywhere]">
        {text.lead}
        <span className="font-mono tabular-nums">{text.amount}</span>
      </p>
      <button className={actionClass} onClick={() => run(onUndo)} type="button">
        <Undo2 aria-hidden className="size-4" />
        Undo
      </button>
      <button className={actionClass} onClick={() => run(onView)} type="button">
        View
      </button>
    </div>
  )
}

export const showExpenseSaveToast = (options: ExpenseSaveToastOptions) => {
  toast.custom((id) => <ExpenseSaveToast id={id} {...options} />, {
    duration: TOAST_MS,
  })
}
