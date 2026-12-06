import { Children, type ReactNode } from "react"
import { View } from "react-native"

import { Divider } from "@/components/divider"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function ListCard({ children }: { children: ReactNode }) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        overflow: "hidden",
      }}
    >
      {Children.map(Children.toArray(children), (child, index) => (
        <>
          {index > 0 ? <Divider /> : null}
          {child}
        </>
      ))}
    </View>
  )
}
