import * as Linking from "expo-linking"
import {
  useFocusEffect,
  useLocalSearchParams,
  useRootNavigationState,
  useRouter,
} from "expo-router"
import { useCallback, useRef, useState } from "react"
import { BackHandler, View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { describeConnectFailure } from "@/lib/connect-form"
import {
  accessibleHome,
  decideInviteLink,
  inviteServerTargetFromUrl,
  parseInviteServerParams,
} from "@/lib/invite-server"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"
import {
  clearPendingInvite,
  dismissInviteLink,
  getSession,
  isInviteLinkDismissed,
  keepPendingInvite,
} from "@/session/store"
import { useSession } from "@/session/use-session"

export default function InviteServerScreen() {
  const session = useSession()
  const { connectForInvite } = useSessionActions()
  const router = useRouter()
  const params = useLocalSearchParams<{
    origin?: string | string[]
    pasted?: string | string[]
    server?: string | string[]
    token?: string | string[]
  }>()
  const pastedParam = Array.isArray(params.pasted)
    ? params.pasted[0]
    : params.pasted
  const originParam = params.origin ?? params.server
  const returnedUrl = Linking.useURL()
  const navigationState = useRootNavigationState()
  const target =
    parseInviteServerParams({
      origin: originParam,
      token: params.token,
    }) ?? inviteServerTargetFromUrl(returnedUrl)
  const sessionReady = session.phase !== "loading"
  const navigationReady = navigationState?.key != null
  const decision =
    target === null || isInviteLinkDismissed(target.origin, target.token)
      ? null
      : decideInviteLink(target, {
          origin: session.origin,
          token: session.token,
        })
  const confirmed = useRef(false)
  const redirected = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useFocusEffect(
    useCallback(() => {
      if (
        confirmed.current ||
        redirected.current ||
        !sessionReady ||
        !navigationReady
      ) {
        return undefined
      }
      if (decision === null) {
        redirected.current = true
        router.replace(accessibleHome(getSession()))
        return undefined
      }
      if (decision.kind === "open") {
        redirected.current = true
        if (pastedParam) {
          router.replace({
            params: { pasted: pastedParam, token: decision.token },
            pathname: "/join/[token]",
          })
        } else {
          router.replace(`/join/${decision.token}`)
        }
        return undefined
      }
      if (decision.kind === "keep-invite") {
        redirected.current = true
        keepPendingInvite({
          pasted: pastedParam ?? null,
          token: decision.token,
        })
        router.replace(accessibleHome(getSession()))
        return undefined
      }
      return undefined
    }, [decision, navigationReady, pastedParam, router, sessionReady])
  )

  const leaveRef = useRef<(() => void) | null>(null)

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          if (leaveRef.current === null) {
            return false
          }
          leaveRef.current()
          return true
        }
      )
      return () => subscription.remove()
    }, [])
  )

  if (
    !sessionReady ||
    !navigationReady ||
    decision === null ||
    decision.kind !== "confirm"
  ) {
    leaveRef.current = null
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
    if (confirmed.current) return
    redirected.current = true
    dismissInviteLink(decision.origin, decision.token)
    if (session.pendingInvite?.token === decision.token) {
      void clearPendingInvite()
    }
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace(accessibleHome(getSession()))
  }
  leaveRef.current = leave

  const confirm = async () => {
    if (confirmed.current || redirected.current) {
      return
    }
    setError(null)
    setBusy(true)
    confirmed.current = true
    try {
      await connectForInvite(
        decision.origin,
        decision.token,
        pastedParam ?? null
      )
      router.replace(accessibleHome(getSession()))
    } catch (caught) {
      confirmed.current = false
      setError(describeConnectFailure(caught).message)
      setBusy(false)
    }
  }

  return (
    <Screen
      header={
        <ScreenHeader
          right={
            <HeaderAction
              accessibilityLabel="Cancel"
              disabled={busy}
              label="Cancel"
              onPress={leave}
            />
          }
        />
      }
    >
      <View style={{ gap: 10 }}>
        <AppText variant="display">{`Join a group on ${host}?`}</AppText>
        <AppText tone="muted">{body}</AppText>
      </View>

      <View style={{ gap: 12 }}>
        {error ? <ErrorNotice message={error} /> : null}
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
    </Screen>
  )
}
