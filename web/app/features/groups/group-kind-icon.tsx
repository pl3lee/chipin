import { type GroupKind, groupKind } from "@chipin/core/group-kind"
import { Heart, House, type LucideIcon, Plane, UsersRound } from "lucide-react"
import { cn } from "~/lib/utils"

export const GROUP_KIND_ICONS: Record<GroupKind, LucideIcon> = {
  couple: Heart,
  home: House,
  other: UsersRound,
  trip: Plane,
}

export type GroupKindIconProps = {
  className?: string
  kind: string
  size?: "sm" | "md" | "lg"
}

const sizeClassName = {
  lg: "size-11 rounded-[11px] [&_svg]:size-5",
  md: "size-9 rounded-[9px] [&_svg]:size-4",
  sm: "size-7 rounded-[8px] [&_svg]:size-3.5",
} as const

export function GroupKindIcon({
  className,
  kind,
  size = "md",
}: GroupKindIconProps) {
  const definition = groupKind(kind)
  const Icon = GROUP_KIND_ICONS[definition.id]

  return (
    <span
      aria-label={definition.label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-primary/10 text-primary",
        sizeClassName[size],
        className
      )}
      role="img"
      title={definition.label}
    >
      <Icon />
    </span>
  )
}
