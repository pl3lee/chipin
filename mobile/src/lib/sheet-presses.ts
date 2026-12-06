import type { PlatformOSType } from "react-native"

export type SheetPresses = {
  press: (action: () => void, close: () => void) => void
  dismissed: () => void
}

// iOS presents one view controller at a time, so a row that presents another one
// (an alert, the share sheet, a modal) is dropped when it runs while the sheet is
// still dismissing. `Modal.onDismiss` fires on iOS only, and only once the
// dismissal finished.
// https://reactnative.dev/docs/modal#ondismiss
export function runsAfterDismiss(platform: PlatformOSType): boolean {
  return platform === "ios"
}

export function createSheetPresses(platform: PlatformOSType): SheetPresses {
  let pending: (() => void) | null = null

  return {
    press(action, close) {
      if (!runsAfterDismiss(platform)) {
        close()
        action()
        return
      }

      pending = action
      close()
    },
    dismissed() {
      const action = pending
      pending = null
      action?.()
    },
  }
}
