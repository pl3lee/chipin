import { type GroupKind, groupKind } from "@chipin/core/group-kind"
import type { LucideIcon } from "lucide-react-native"
import { Heart, House, Plane, UsersRound } from "lucide-react-native"
import { View } from "react-native"
import { SkeletonBlock } from "@/components/skeleton"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export const GROUP_KIND_ICONS: Record<GroupKind, LucideIcon> = {
  couple: Heart,
  home: House,
  other: UsersRound,
  trip: Plane,
}

const SIZES = { lg: 44, md: 34, sm: 28 } as const

export function GroupKindIcon({
  kind,
  size = "md",
}: {
  kind: string
  size?: keyof typeof SIZES
}) {
  const { colors } = useTheme()
  const Icon = GROUP_KIND_ICONS[groupKind(kind).id]
  const box = SIZES[size]

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        alignItems: "center",
        backgroundColor: colors.accentSoft,
        borderRadius: radii.control,
        height: box,
        justifyContent: "center",
        width: box,
      }}
    >
      <Icon color={colors.accent} size={box * 0.52} strokeWidth={1.8} />
    </View>
  )
}

export function GroupKindIconSkeleton({
  size = "md",
}: {
  size?: keyof typeof SIZES
}) {
  const box = SIZES[size]

  return <SkeletonBlock height={box} radius={radii.control} width={box} />
}
