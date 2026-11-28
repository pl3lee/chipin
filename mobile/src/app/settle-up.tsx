import { Stack, useLocalSearchParams, useRouter } from "expo-router"

import { SettleUpView } from "@/components/settle-up/settle-up-view"

const single = (value: string | string[] | undefined): string | null => {
  if (typeof value === "string") {
    return value === "" ? null : value
  }
  if (Array.isArray(value)) {
    return value[0] ?? null
  }
  return null
}

export default function SettleUpScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{
    groupId?: string
    paymentId?: string
    personId?: string
  }>()

  const close = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)")
  }

  return (
    <>
      <Stack.Screen
        options={{
          presentation: "modal",
          title:
            single(params.paymentId) === null ? "Settle up" : "Edit payment",
        }}
      />
      <SettleUpView
        groupId={single(params.groupId)}
        onClose={close}
        paymentId={single(params.paymentId)}
        personId={single(params.personId)}
      />
    </>
  )
}
