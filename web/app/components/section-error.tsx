import { type LoadSection, sectionLoadError } from "@chipin/core/section-error"

import { Button } from "~/components/ui/button"

export function SectionError({
  onRetry,
  retrying,
  section,
}: {
  section: LoadSection
  onRetry: () => void
  retrying: boolean
}) {
  const { body, title } = sectionLoadError(section)

  return (
    <div className="rounded-[10px] border border-border bg-card px-4 py-6 text-center">
      <p className="font-heading font-semibold text-base">{title}</p>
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
