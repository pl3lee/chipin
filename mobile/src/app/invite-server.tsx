import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { describeConnectFailure } from "@/lib/connect-form"
import { decideInviteLink } from "@/lib/invite-server"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"
import { keepPendingInvite } from "@/session/store"
import { useSession } from "@/session/use-session"

export default function InviteServerScreen() {
  const session = useSession()
  const { connectForInvite } = useSessionActions()
  const router = useRouter()
  const params = useLocalSearchParams<{ origin?: string; token?: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const decision = decideInviteLink(
    {
      origin: typeof params.origin === "string" ? params.origin : "",
      token: typeof params.token === "string" ? params.token : "",
    },
    { origin: session.origin, token: session.token }
  )
  const kind = decision.kind
  const passToken = decision.kind === "confirm" ? null : decision.token

  useEffect(() => {
    if (passToken === null) {
      return
    }
    if (kind === "open") {
      router.replace(`/join/${passToken}`)
      return
    }
    keepPendingInvite(passToken)
    router.replace("/")
  }, [kind, passToken, router])

  if (decision.kind !== "confirm") {
    return <Screen>{null}</Screen>
  }

  const host = serverHost(decision.origin)
  const signedInHost =
    session.origin !== null && session.token !== null
      ? serverHost(session.origin)
      : null
  const body =
    signedInHost === null
      ? `This invite is for a group on ${host}. You will sign in there.`
      : `This invite is for a group on ${host}. You will sign out of ${signedInHost} and sign in there.`

  const leave = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/")
  }

  const confirm = async () => {
    if (busy) {
      return
    }
    setError(null)
    setBusy(true)
    try {
      await connectForInvite(decision.origin, decision.token)
      router.replace("/")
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
