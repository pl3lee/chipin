import { useWindowDimensions } from "react-native"

/** Narrower than this and even a short balance has no room beside the label. */
export const NARROW_WIDTH = 360

/** Past this text multiplier a single-line label no longer fits its row. */
export const LARGE_FONT_SCALE = 1.15

/**
 * True when a row's trailing column should drop under the label instead. A
 * normal phone at the default text size keeps one line; a narrow one, or any
 * phone at a bigger text size, stacks.
 */
export function useStackedRows(): boolean {
  const { fontScale, width } = useWindowDimensions()
  return width < NARROW_WIDTH || fontScale > LARGE_FONT_SCALE
}

/** True when labels grow enough that side-by-side controls stop fitting. */
export function useLargeText(): boolean {
  const { fontScale } = useWindowDimensions()
  return fontScale > LARGE_FONT_SCALE
}
