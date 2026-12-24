import { useState, useSyncExternalStore } from "react"
import { AccessibilityInfo } from "react-native"

let preference: boolean | null = null
let unsubscribe: (() => void) | undefined
const listeners = new Set<() => void>()

function updatePreference(enabled: boolean) {
  preference = enabled
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!unsubscribe) {
    let active = true
    let receivedChange = false
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        receivedChange = true
        updatePreference(enabled)
      }
    )
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (enabled) => {
        if (active && !receivedChange) {
          updatePreference(enabled)
        }
      },
      () => {}
    )
    unsubscribe = () => {
      active = false
      subscription.remove()
    }
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      unsubscribe?.()
      unsubscribe = undefined
      preference = null
    }
  }
}

const getPreference = () => preference

export function useReducedMotion(visible: boolean): boolean {
  const enabled = useSyncExternalStore(subscribe, getPreference, getPreference)
  const [presentation, setPresentation] = useState({
    reduced: enabled !== false,
    visible,
  })
  // Android recreates a native Modal if its animation type changes.
  if (presentation.visible !== visible) {
    setPresentation({
      reduced: visible ? enabled !== false : presentation.reduced,
      visible,
    })
  }

  return presentation.reduced
}
