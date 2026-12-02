import { useQueryClient } from "@tanstack/react-query"
import * as AppleAuthentication from "expo-apple-authentication"
import * as Linking from "expo-linking"
import { useRouter } from "expo-router"
import * as WebBrowser from "expo-web-browser"
import { useState } from "react"
import { Alert, Platform } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { SettingsGroup, SettingsRow } from "@/components/settings/rows"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  useDeleteV1MeSignInMethodsProvider,
  useGetV1MeSignInMethods,
  usePostV1MeSignInMethodsAppleMobile,
  usePostV1MeSignInMethodsByProviderConnect,
} from "@/generated/api/client"
import type { SignInMethodBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import {
  appleConnectRequest,
  connectResultMessage,
  methodDetail,
  providerLabel,
  readConnectReturn,
  signInMethodErrorMessage,
} from "@/lib/sign-in-methods"
import { isAppleSignInCancellation } from "@/session/apple"
import { createNonce, createState } from "@/session/pkce"
import { useSession } from "@/session/use-session"

// The browser sends the connect back through this path of the app's own scheme,
// which the server only accepts from a build that owns it.
const CONNECT_REDIRECT_PATH = "settings/connect"

export default function SignInMethodsScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const session = useSession()
  const methodsQuery = useGetV1MeSignInMethods()
  const startConnect = usePostV1MeSignInMethodsByProviderConnect()
  const connectApple = usePostV1MeSignInMethodsAppleMobile()
  const disconnectMethod = useDeleteV1MeSignInMethodsProvider()
  const [busyProvider, setBusyProvider] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const methods = successData(methodsQuery.data?.data)?.methods ?? []

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  // connectThroughBrowser hands the provider page to an auth session bound to
  // this app, so the callback lands here with one word and this app's state.
  const connectThroughBrowser = async (provider: string) => {
    setMessage(null)
    setBusyProvider(provider)

    try {
      const redirectUri = Linking.createURL(CONNECT_REDIRECT_PATH)
      const expectedState = createState()
      const response = await startConnect.mutateAsync({
        data: { redirect_uri: redirectUri, state: expectedState },
        provider,
      })
      const body = successData(response.data)
      if (!body) {
        throw new Error("Connecting failed. Try again.")
      }

      const startUrl = session.origin
        ? new URL(body.start_url, session.origin).toString()
        : body.start_url
      const result = await WebBrowser.openAuthSessionAsync(
        startUrl,
        redirectUri
      )
      if (result.type !== "success") {
        return
      }

      const params = Linking.parse(result.url).queryParams ?? {}
      const outcome = readConnectReturn(params, expectedState)
      await queryClient.invalidateQueries()

      const connected = connectResultMessage(outcome)
      setMessage(connected)
      if (outcome !== "connected") {
        Alert.alert(
          "Could not connect",
          connected ?? "Connecting stopped before it finished. Try again."
        )
      }
    } catch (error) {
      Alert.alert("Could not connect", signInMethodErrorMessage(error))
    } finally {
      setBusyProvider(null)
    }
  }

  // iOS keeps Apple's own sheet: it proves the identity here and the server
  // verifies the same credential it verifies for a sign-in.
  const connectThroughAppleSheet = async () => {
    setMessage(null)
    setBusyProvider("apple")

    try {
      const nonce = await createNonce()
      let credential: AppleAuthentication.AppleAuthenticationCredential
      try {
        credential = await AppleAuthentication.signInAsync({
          nonce: nonce.hashed,
          requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
        })
      } catch (error) {
        if (isAppleSignInCancellation(error)) {
          return
        }
        throw error
      }

      const request = appleConnectRequest(credential, nonce.raw)
      if (!request) {
        throw new Error(
          "Apple did not return a sign-in we can verify. Try again."
        )
      }

      await connectApple.mutateAsync({ data: request })
      await queryClient.invalidateQueries()
      setMessage("Connected. You can sign in with it now.")
    } catch (error) {
      Alert.alert("Could not connect", signInMethodErrorMessage(error))
    } finally {
      setBusyProvider(null)
    }
  }

  const connect = async (provider: string) => {
    if (provider === "apple" && Platform.OS === "ios") {
      await connectThroughAppleSheet()
      return
    }
    await connectThroughBrowser(provider)
  }

  const disconnect = async (method: SignInMethodBody) => {
    setMessage(null)
    setBusyProvider(method.provider)

    try {
      await disconnectMethod.mutateAsync({ provider: method.provider })
      await queryClient.invalidateQueries()
      setMessage(`${providerLabel(method.provider)} disconnected.`)
    } catch (error) {
      Alert.alert("Could not disconnect", signInMethodErrorMessage(error))
    } finally {
      setBusyProvider(null)
    }
  }

  const confirmDisconnect = (method: SignInMethodBody) => {
    Alert.alert(
      `Disconnect ${providerLabel(method.provider)}?`,
      "You can connect it again later. Your sessions stay signed in, and a new sign-in needs one of your other methods.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void disconnect(method),
          style: "destructive",
          text: `Disconnect ${providerLabel(method.provider)}`,
        },
      ]
    )
  }

  return (
    <Screen
      onRefresh={() => void methodsQuery.refetch()}
      refreshing={methodsQuery.isFetching}
    >
      <ScreenHeader onBack={goBack} title="Sign-in methods" />

      {message ? <AppText variant="small">{message}</AppText> : null}

      <AppText tone="muted" variant="small">
        Every way you can sign in to this ChipIn account. Connect another one
        the server offers, or disconnect the ones you no longer use.
      </AppText>

      {methodsQuery.isLoading ? <SkeletonList rows={2} /> : null}

      {!methodsQuery.isLoading && methodsQuery.error ? (
        <ErrorNotice
          message={describeError(methodsQuery.error)}
          onRetry={() => void methodsQuery.refetch()}
        />
      ) : null}

      {!methodsQuery.isLoading && !methodsQuery.error ? (
        <SettingsGroup>
          {methods.map((method) => (
            <SettingsRow
              detail={methodDetail(method)}
              key={method.provider}
              label={providerLabel(method.provider)}
              right={
                <Button
                  disabled={busyProvider !== null}
                  label={method.connected ? "Disconnect" : "Connect"}
                  loading={busyProvider === method.provider}
                  onPress={() => {
                    if (method.connected) {
                      confirmDisconnect(method)
                      return
                    }
                    void connect(method.provider)
                  }}
                  style={{ minHeight: 40 }}
                  variant={method.connected ? "secondary" : "primary"}
                />
              }
            />
          ))}
        </SettingsGroup>
      ) : null}

      <AppText tone="muted" variant="small">
        $
        {Platform.OS === "ios"
          ? "Apple uses its own sheet here. Google opens in the browser and comes back to this app."
          : "Both providers open in the browser and come back to this app."}
      </AppText>
    </Screen>
  )
}
