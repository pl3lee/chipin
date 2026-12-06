import { useIsFocused } from "expo-router"

/** A screen's queries subscribe only while the screen is in front. */
export function useScreenSubscribed(): boolean {
  return useIsFocused()
}
