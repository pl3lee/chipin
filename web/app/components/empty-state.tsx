import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "~/lib/utils"

export type EmptyStateProps = {
  icon?: LucideIcon
  title: string
  description?: string
  action?: ReactNode
  className?: string
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  const titleWithStop = /[.!?]$/.test(title) ? title : `${title}.`

  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-[10px] border border-border border-dashed bg-card/60 px-6 py-10 text-center",
        className
      )}
    >
      {Icon && (
        <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon className="size-5" />
        </span>
      )}
      <div className="space-y-1">
        <p className="font-heading font-semibold text-base">{titleWithStop}</p>
        {description && (
          <p className="mx-auto max-w-sm text-muted-foreground text-sm">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  )
}
