import { TriangleAlert } from "lucide-react"
import { Alert, AlertAction, AlertTitle } from "~/components/ui/alert"
import { Button } from "~/components/ui/button"

export function GroupSectionError({
  onRetry,
  retrying,
  section,
}: {
  onRetry: () => void
  retrying: boolean
  section: "balances" | "totals"
}) {
  return (
    <Alert className="mt-2" variant="destructive">
      <TriangleAlert />
      <AlertTitle>Couldn't load {section}.</AlertTitle>
      <AlertAction>
        <Button
          disabled={retrying}
          onClick={onRetry}
          size="sm"
          variant="outline"
        >
          Retry {section}
        </Button>
      </AlertAction>
    </Alert>
  )
}
