import type { RecordedPayment } from "@chipin/core/payment-draft"
import { Check } from "lucide-react"
import { toast } from "sonner"

export const showRecordedToast = (
  line: RecordedPayment | null,
  onViewPayment?: () => void
) => {
  toast.success(
    <>
      {line ? line.prefix : "Payment updated"}
      {line?.amount ? (
        <span className="font-mono tabular-nums">{line.amount}</span>
      ) : null}
      {line?.suffix ?? ""}
    </>,
    {
      action: onViewPayment
        ? { label: "View payment", onClick: onViewPayment }
        : undefined,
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
