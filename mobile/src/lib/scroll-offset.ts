/** A view's reported position, and the key of the view it sits inside. */
export type ScrollLayout = { parent?: string; y: number }

/**
 * Where a remembered view sits in the scroll content, in dp.
 *
 * React Native reports a layout's y relative to its own parent, so a field
 * inside a container reports a position that knows nothing about the header,
 * the suggestions or the sheet above that container. Following the parent keys
 * adds those back, which is what the scroll needs to move the field into view.
 *
 * A missing or looping parent stops the walk with what is known so far, and a
 * key that was never laid out resolves to undefined, so a scroll is skipped
 * rather than sent to the wrong place.
 */
export function contentOffset(
  layouts: Readonly<Record<string, ScrollLayout>>,
  key: string
): number | undefined {
  const start = layouts[key]
  if (start === undefined) {
    return undefined
  }

  let y = start.y
  let parent = start.parent
  const walked = new Set([key])

  while (parent !== undefined && !walked.has(parent)) {
    const layout = layouts[parent]
    if (layout === undefined) {
      break
    }
    walked.add(parent)
    y += layout.y
    parent = layout.parent
  }

  return y
}

const REVEAL_MARGIN = 8

export type RevealBounds = {
  composerTop: number
  composerBottom: number
  viewportTop: number
  viewportBottom: number
  keyboardOverlap: number
}

/**
 * Returns null when the whole row is visible including exact edges, else the
 * signed scroll delta (negative above, positive below) with an 8dp margin on
 * the clipped edge only.
 */
export function revealScrollDelta(bounds: RevealBounds): number | null {
  if (bounds.composerTop < bounds.viewportTop) {
    return bounds.composerTop - bounds.viewportTop - REVEAL_MARGIN
  }
  const visibleBottom = bounds.viewportBottom - bounds.keyboardOverlap
  if (bounds.composerBottom > visibleBottom) {
    return bounds.composerBottom - visibleBottom + REVEAL_MARGIN
  }
  return null
}
