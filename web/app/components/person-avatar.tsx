import { cn } from "~/lib/utils"

export type PersonAvatarSize = "sm" | "md" | "lg"

export type PersonAvatarProps = {
  id: string
  name: string
  isPlaceholder?: boolean
  singleInitial?: boolean
  size?: PersonAvatarSize
  className?: string
}

const AVATAR_HUE_COUNT = 8

const sizeClassName: Record<PersonAvatarSize, string> = {
  lg: "size-11 text-sm",
  md: "size-8 text-[11px]",
  sm: "size-6 text-[10px]",
}

export const avatarColorIndex = (id: string) => {
  let hash = 0
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0
  }

  return hash % AVATAR_HUE_COUNT
}

export const initialsOf = (name: string, singleInitial = false) => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) {
    return "?"
  }

  const firstInitial = parts[0][0].toUpperCase()
  if (singleInitial) {
    return firstInitial
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase()
  }

  return `${firstInitial}${parts[parts.length - 1][0]}`.toUpperCase()
}

export function PersonAvatar({
  id,
  name,
  isPlaceholder = false,
  singleInitial = false,
  size = "md",
  className,
}: PersonAvatarProps) {
  return (
    <span
      aria-label={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border font-medium text-foreground/85",
        isPlaceholder
          ? "border-foreground/40 border-dashed"
          : "border-transparent",
        sizeClassName[size],
        className
      )}
      role="img"
      style={{
        backgroundColor: `var(--avatar-${avatarColorIndex(id) + 1})`,
      }}
    >
      {initialsOf(name, singleInitial)}
    </span>
  )
}
