import { Notice } from "./notice"

export function ErrorNotice({
  message,
  onRetry,
  retryLabel = "Try again",
}: {
  message: string
  onRetry?: () => void
  retryLabel?: string
}) {
  return (
    <Notice
      message={message}
      onRetry={onRetry}
      retryLabel={retryLabel}
      tone="error"
    />
  )
}
