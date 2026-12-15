import { Ionicons } from "@expo/vector-icons"
import type { ComponentProps } from "react"
import { Pressable } from "react-native"

import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

type HeaderActionProps = {
  accessibilityLabel: string
  disabled?: boolean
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
      accessibilityState={{ disabled: props.disabled === true }}
      disabled={props.disabled}
      hitSlop={8}
      onPress={props.onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        height: 44,
        justifyContent: "center",
        minWidth: 44,
        opacity: props.disabled ? 0.4 : pressed ? 0.6 : 1,
        paddingHorizontal: props.name === undefined ? 4 : 0,
        width: props.name === undefined ? undefined : 44,
      })}
    >
      {props.name === undefined ? (
        <AppText
          numberOfLines={1}
          tone={props.disabled ? "muted" : "accent"}
          variant="body"
        >
          {props.label}
        </AppText>
      ) : (
        <Ionicons
          color={props.disabled ? colors.muted : colors.ink}
          name={props.name}
          size={24}
        />
      )}
    </Pressable>
  )
}
