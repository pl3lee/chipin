import type { RecordedPayment } from "@chipin/core/payment-draft"
import { Check } from "lucide-react"
import { toast } from "sonner"

/**
 * The inverse success toast a recorded payment closes with: it names the balance the payment
 * leaves behind, so the check and the colours stay out of the dialog's save path.
 */
export const showRecordedToast = (line: RecordedPayment | null) => {
  toast.success(
    <>
      {line ? line.prefix : "Payment updated"}
      {line?.amount ? (
        <span className="font-mono tabular-nums">{line.amount}</span>
      ) : null}
      {line?.suffix ?? ""}
    </>,
    {
      closeButton: false,
      icon: <Check className="size-4 text-on-inverse-owed" />,
      style: {
        background: "var(--foreground)",
        border: "none",
        borderRadius: "10px",
        color: "var(--background)",
      },
    }
  )
}
