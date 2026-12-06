export const SHEET_OPEN_MS = 250
export const SHEET_CLOSE_MS = 200

export type SheetEasing = "ease-in" | "ease-out"

export type SheetMotion = {
  durationMs: number
  easing: SheetEasing
  /** Whether the modal hides once the value lands, which only a close does. */
  hides: boolean
  toValue: 0 | 1
}

/**
 * What a sheet's animated value does next. `mounted` is whether the modal is on
 * screen, which outlives `visible` by the exit animation, so a sheet that is
 * closed and already hidden has nothing left to run; one that is asked to open
 * again while it leaves animates back in from wherever the value reached.
 */
export const sheetMotion = (
  visible: boolean,
  mounted: boolean
): SheetMotion | null => {
  if (visible) {
    return {
      durationMs: SHEET_OPEN_MS,
      easing: "ease-out",
      hides: false,
      toValue: 1,
    }
  }
  if (!mounted) {
    return null
  }
  return {
    durationMs: SHEET_CLOSE_MS,
    easing: "ease-in",
    hides: true,
    toValue: 0,
  }
}

/**
 * How far below its resting place the panel starts at value 0. Reduced motion
 * keeps it at 0, so the panel fades instead of sliding; until `onLayout` reports
 * the panel, the window height is what keeps it off screen.
 */
export const sheetSlide = (
  panelHeight: number | null,
  windowHeight: number,
  reduceMotion: boolean
): number => {
  if (reduceMotion) {
    return 0
  }
  return panelHeight ?? windowHeight
}
