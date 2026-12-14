import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { describeConnectFailure } from "@/lib/connect-form"
import {
  accessibleHome,
  decideInviteLink,
  parseInviteServerParams,
} from "@/lib/invite-server"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"
import { getSession, keepPendingInvite } from "@/session/store"
import { useSession } from "@/session/use-session"

export default function InviteServerScreen() {
  const session = useSession()
  const { connectForInvite } = useSessionActions()
  const router = useRouter()
  const params = useLocalSearchParams<{
    origin?: string
    pasted?: string | string[]
    token?: string
  }>()
  const pastedParam = Array.isArray(params.pasted)
    ? params.pasted[0]
    : params.pasted
  const [decision] = useState(() => {
    const target = parseInviteServerParams(params)
    return target === null
      ? null
      : decideInviteLink(target, {
          origin: session.origin,
          token: session.token,
        })
  })
  const [signedInHost] = useState(() =>
    session.origin !== null && session.token !== null
      ? serverHost(session.origin)
      : null
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (decision === null) {
      router.replace(accessibleHome(getSession()))
      return
    }
    if (decision.kind === "open") {
      if (pastedParam) {
        router.replace({
          params: { pasted: pastedParam, token: decision.token },
          pathname: "/join/[token]",
        })
      } else {
        router.replace(`/join/${decision.token}`)
      }
      return
    }
    if (decision.kind === "keep-invite") {
      keepPendingInvite(decision.token, pastedParam ?? null)
      router.replace(accessibleHome(getSession()))
    }
  }, [decision, pastedParam, router])

  if (decision === null || decision.kind !== "confirm") {
    return <Screen>{null}</Screen>
  }

  const host = serverHost(decision.origin)
  const body =
    signedInHost === null
      ? `This invite is for a group on ${host}. You will sign in there.`
      : `This invite is for a group on ${host}. You will sign out of ${signedInHost} and sign in there.`

  const leave = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace(accessibleHome(getSession()))
  }

  const confirm = async () => {
    if (busy) {
      return
    }
    setError(null)
    setBusy(true)
    try {
      await connectForInvite(decision.origin, decision.token)
      if (pastedParam) {
        keepPendingInvite(decision.token, pastedParam)
      }
      router.replace(accessibleHome(getSession()))
    } catch (caught) {
      setError(describeConnectFailure(caught).message)
      setBusy(false)
    }
  }

  return (
    <Screen contentStyle={{ justifyContent: "center" }}>
      <View style={{ gap: 10 }}>
        <AppText variant="display">{`Join a group on ${host}?`}</AppText>
        <AppText tone="muted">{body}</AppText>
      </View>

      <View style={{ gap: 12 }}>
        <Button
          label="Continue"
          loading={busy}
          onPress={() => void confirm()}
        />
        <Button
          disabled={busy}
          label="Cancel"
          onPress={leave}
          variant="secondary"
        />
      </View>

      {error ? <ErrorNotice message={error} /> : null}
    </Screen>
  )
}
