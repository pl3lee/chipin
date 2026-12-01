import type { Href } from "expo-router"
import { useRouter } from "expo-router"

import type { OnboardingTarget } from "@/lib/onboarding"

// useTarget follows a step decision: back leaves the screen, navigate returns to
// the app underneath the flow, and push and replace open the next screen.
export const useTarget = (): ((target: OnboardingTarget) => void) => {
  const router = useRouter()

  return (target: OnboardingTarget) => {
    switch (target.kind) {
      case "back":
        if (router.canGoBack()) {
          router.back()
          return
        }
        router.replace("/(tabs)" as Href)
        return
      case "navigate":
        router.navigate(target.path as Href)
        return
      case "push":
        router.push(target.path as Href)
        return
      case "replace":
        router.replace(target.path as Href)
    }
  }
}
