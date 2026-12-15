import type { LucideIcon } from "lucide-react"

export function SettingsSectionHeader({
  description,
  headingId,
  icon: Icon,
  title,
}: {
  description?: string
  headingId?: string
  icon: LucideIcon
  title: string
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <div>
        <h2
          className="font-heading font-semibold text-lg tracking-tight"
          id={headingId}
        >
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-muted-foreground text-sm">{description}</p>
        ) : null}
      </div>
    </div>
  )
}
