export type SheetPresses = {
  /** Holds a row's action for the close; a second press waits for the next open. */
  press: (action: () => void, close: () => void) => void
  /** The sheet is gone: runs the action a row held, once. */
  dismissed: () => void
  /** A fresh open: rows take presses again. */
  opened: () => void
}

export function createSheetPresses(): SheetPresses {
  let held: (() => void) | null = null

  return {
    opened() {
      held = null
    },
    press(action, close) {
      if (held !== null) {
        return
      }
      held = action
      close()
    },
    dismissed() {
      const action = held
      held = null
      action?.()
    },
  }
}
