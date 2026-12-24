import { avatarColorIndex, avatarInitials } from "@chipin/core/avatar"
import { useState } from "react"

import { avatarImageSrc } from "~/lib/avatar-image"
import { cn } from "~/lib/utils"

export type PersonAvatarSize = "sm" | "md" | "lg"

export type PersonAvatarProps = {
  avatarUrl?: string | null
  id: string
  name: string
  isPlaceholder?: boolean
  singleInitial?: boolean
  size?: PersonAvatarSize
  className?: string
}

const sizeClassName: Record<PersonAvatarSize, string> = {
  lg: "size-11 text-sm",
  md: "size-8 text-[11px]",
  sm: "size-6 text-[10px]",
}

export function PersonAvatar({
  avatarUrl,
  id,
  name,
  isPlaceholder = false,
  singleInitial = false,
  size = "md",
  className,
}: PersonAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const src = avatarImageSrc(avatarUrl)

  if (src && failedUrl !== src) {
    return (
      <img
        alt={name}
        className={cn(
          "inline-block shrink-0 rounded-full border object-cover",
          isPlaceholder
            ? "border-foreground/40 border-dashed"
            : "border-transparent",
          sizeClassName[size],
          className
        )}
        draggable={false}
        onError={() => setFailedUrl(src)}
        referrerPolicy="no-referrer"
        src={src}
      />
    )
  }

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
      {singleInitial ? avatarInitials(name).charAt(0) : avatarInitials(name)}
    </span>
  )
}
