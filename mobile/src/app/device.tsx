import { Redirect, useLocalSearchParams } from "expo-router"

import { formatUserCode } from "@/lib/device-approval"

// The approval sheet lives on the Agents screen, so a chipin://device link
// hands its code to that screen instead of drawing a second copy of it.
export default function DeviceLinkScreen() {
  const params = useLocalSearchParams<{ user_code?: string }>()
  const code =
    typeof params.user_code === "string" ? formatUserCode(params.user_code) : ""

  return (
    <Redirect
      href={
        code === ""
          ? "/settings/agents"
          : { params: { user_code: code }, pathname: "/settings/agents" }
      }
    />
  )
}
