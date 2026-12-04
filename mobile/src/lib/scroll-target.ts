/** The field the scroll is currently meant to bring into view. */
export type ScrollTarget = { key: string; seq: number; y: number }

export type ScrollTargetAction =
  | { kind: "focus"; key: string; y: number }
  | { kind: "blur"; key: string }
  | { kind: "keyboardHidden" }

/**
 * The target a scroll should follow.
 *
 * A field that takes focus replaces the target, and a field that loses focus
 * clears it — but only its own target. Focus can move as blur, focus or as
 * focus, blur, so a late blur from the field that was left must not cancel the
 * field that just arrived.
 *
 * Dismissing the keyboard spends the target as well: the scroll is retried when
 * the keyboard reports its height, and replaying a target from a field that no
 * longer has focus would scroll away from the field being edited.
 */
export function nextScrollTarget(
  current: ScrollTarget | null,
  action: ScrollTargetAction
): ScrollTarget | null {
  switch (action.kind) {
    case "focus":
      return { key: action.key, seq: (current?.seq ?? 0) + 1, y: action.y }
    case "blur":
      return current !== null && current.key === action.key ? null : current
    case "keyboardHidden":
      return null
  }
}
