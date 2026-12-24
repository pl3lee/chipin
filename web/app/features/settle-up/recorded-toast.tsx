import type { RecordedPayment } from "@chipin/core/payment-draft"
import { Check } from "lucide-react"
import { toast } from "sonner"
import {
  AccountToastContent,
  accountToastAction,
} from "~/features/shell/account-toast"

export const showRecordedToast = (
  account: string,
  paymentId: string,
  line: RecordedPayment | null,
  onViewPayment?: () => void
) => {
  const id = `payment:${paymentId}`
  const runAction = accountToastAction(account)
  toast.success(
    <AccountToastContent account={account} id={id}>
      {line ? line.prefix : "Payment updated"}
      {line?.amount ? (
        <span className="font-mono tabular-nums">{line.amount}</span>
      ) : null}
      {line?.suffix ?? ""}
    </AccountToastContent>,
    {
      action: onViewPayment
        ? {
            label: "View payment",
            onClick: () => void runAction(onViewPayment),
          }
        : undefined,
      closeButton: false,
      icon: <Check className="size-4 text-on-inverse-owed" />,
      id,
      style: {
        background: "var(--foreground)",
        border: "none",
        borderRadius: "10px",
        color: "var(--background)",
      },
    }
  )
}
