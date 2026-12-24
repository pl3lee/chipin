import { Platform } from "react-native"

import { AndroidJsTabsLayout } from "@/components/navigation/android-tabs-layout"
import { IosNativeTabsLayout } from "@/components/navigation/ios-tabs-layout"

export default function TabsLayout() {
  return Platform.OS === "ios" ? (
    <IosNativeTabsLayout />
  ) : (
    <AndroidJsTabsLayout />
  )
}
