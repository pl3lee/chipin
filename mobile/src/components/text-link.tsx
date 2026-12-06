import { Pressable } from "react-native"

import { AppText } from "./text"

export function TextLink({
  children,
  expanded,
  onPress,
}: {
  children: string
  expanded?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        justifyContent: "center",
        minHeight: 44,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <AppText tone="muted" variant="small">
        {children}
      </AppText>
    </Pressable>
  )
}
