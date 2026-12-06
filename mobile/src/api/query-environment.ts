import { focusManager, onlineManager } from "@tanstack/react-query"
import * as Network from "expo-network"
import { AppState } from "react-native"

export function startQueryEnvironment(): void {
  onlineManager.setEventListener((setOnline) => {
    let initialized = false

    const subscription = Network.addNetworkStateListener((state) => {
      initialized = true
      setOnline(!!state.isConnected)
    })

    Network.getNetworkStateAsync()
      .then((state) => {
        if (!initialized) {
          setOnline(!!state.isConnected)
        }
      })
      .catch(() => {
        // getNetworkStateAsync rejects on some platforms and SDK versions.
      })

    return subscription.remove
  })

  focusManager.setEventListener((setFocused) => {
    const subscription = AppState.addEventListener("change", (status) => {
      setFocused(status === "active")
    })

    return () => subscription.remove()
  })
}
