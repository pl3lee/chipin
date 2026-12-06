import { Ionicons } from "@expo/vector-icons"
import type { ComponentProps } from "react"
import { Pressable } from "react-native"

import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

type HeaderActionProps = {
  accessibilityLabel: string
  onPress: () => void
}

type IconHeaderAction = HeaderActionProps & {
  label?: undefined
  name: ComponentProps<typeof Ionicons>["name"]
}

type TextHeaderAction = HeaderActionProps & {
  label: string
  name?: undefined
}

/** An icon or a text label, never both. */
export function HeaderAction(props: IconHeaderAction | TextHeaderAction) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityLabel={props.accessibilityLabel}
      accessibilityRole="button"
      hitSlop={8}
      onPress={props.onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        height: 44,
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
        width: props.name === undefined ? undefined : 44,
      })}
    >
      {props.name === undefined ? (
        <AppText tone="accent" variant="body">
          {props.label}
        </AppText>
      ) : (
        <Ionicons color={colors.ink} name={props.name} size={24} />
      )}
    </Pressable>
  )
}
