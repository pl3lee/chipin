import Svg, { Path } from "react-native-svg"
import { useTheme } from "@/theme/use-theme"

const MARK_VIEWBOX = "-8 -8 486 636"
const MARK_WIDTH = 486
const MARK_HEIGHT = 636

/** The ChipIn receipt mark from the app icon, drawn in one colour. */
export function BrandMark({
  color,
  height = 32,
}: {
  color?: string
  height?: number
}) {
  const { colors } = useTheme()
  const tint = color ?? colors.accent
  const width = (height * MARK_WIDTH) / MARK_HEIGHT

  return (
    <Svg
      accessibilityElementsHidden
      fill={tint}
      height={height}
      importantForAccessibility="no"
      stroke={tint}
      strokeLinejoin="round"
      strokeWidth={16}
      viewBox={MARK_VIEWBOX}
      width={width}
    >
      <Path d="M 0 20 Q 0 0 20 0 H 450 Q 470 0 470 20 V 43.1 L 169.4 343.8 L 0 194.7 Z" />
      <Path d="M 0 327.9 L 173.7 480.8 L 470 184.6 V 566 L 411.2 620 L 352.5 566 L 293.8 620 L 235 566 L 176.2 620 L 117.5 566 L 58.8 620 L 0 566 Z" />
    </Svg>
  )
}
