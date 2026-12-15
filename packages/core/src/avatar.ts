export const AVATAR_COLOR_COUNT = 8

export type AvatarScheme = "dark" | "light"

export type AvatarPalette = {
  background: string
  ink: string
}

const LIGHT_BACKGROUNDS = [
  "#EDC388",
  "#FAB8A8",
  "#F5B9BC",
  "#C8D4A8",
  "#AADCBA",
  "#A7C8EA",
  "#D0BAE2",
  "#DED0AC",
] as const

const DARK_BACKGROUNDS = [
  "#90692F",
  "#9A6051",
  "#966164",
  "#6A744C",
  "#4C7B5D",
  "#547291",
  "#796589",
  "#807453",
] as const

export const avatarColorIndex = (id: string): number => {
  let hash = 0
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0
  }
  return hash % AVATAR_COLOR_COUNT
}

export const avatarPalette = (
  id: string,
  scheme: AvatarScheme
): AvatarPalette => {
  const palette = scheme === "dark" ? DARK_BACKGROUNDS : LIGHT_BACKGROUNDS
  return {
    background: palette[avatarColorIndex(id)] ?? (palette[0] as string),
    ink: scheme === "dark" ? "#F3EDE2D9" : "#2B2620D9",
  }
}

export const avatarInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) {
    return "?"
  }
  const first = parts[0] ?? ""
  if (parts.length === 1) {
    return first.slice(0, 2).toUpperCase()
  }
  const last = parts[parts.length - 1] ?? ""
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
}
