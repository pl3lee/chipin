import { useWindowDimensions } from "react-native"

/** A phone column narrow enough that a second column of text has no room. */
export const NARROW_WIDTH = 380

/** Past this text multiplier a single-line label no longer fits its row. */
export const LARGE_FONT_SCALE = 1.15

/** True when a row's trailing column should drop under the label instead. */
export function useStackedRows(): boolean {
  const { fontScale, width } = useWindowDimensions()
  return width <= NARROW_WIDTH || fontScale > LARGE_FONT_SCALE
}

/** True when labels grow enough that side-by-side controls stop fitting. */
export function useLargeText(): boolean {
  const { fontScale } = useWindowDimensions()
  return fontScale > LARGE_FONT_SCALE
}
