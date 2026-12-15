import type { LoadSection } from "@chipin/core/section-error"
import { sectionLoadError } from "@chipin/core/section-error"

import { Button } from "~/components/ui/button"

export function SectionError({
  onRetry,
  retrying,
  section,
}: {
  onRetry: () => void
  retrying: boolean
  section: LoadSection
}) {
  const { body, title } = sectionLoadError(section)

  return (
    <div className="rounded-[10px] border border-border bg-card px-5 py-4">
      <p className="font-heading font-semibold text-sm">{title}</p>
      {body ? (
        <p className="mt-1 text-muted-foreground text-sm">{body}</p>
      ) : null}
      <Button
        className="mt-3"
        disabled={retrying}
        onClick={onRetry}
        size="sm"
        variant="outline"
      >
        {retrying ? "Retrying…" : "Retry"}
      </Button>
    </div>
  )
}
