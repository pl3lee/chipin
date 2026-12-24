import type { SignInMethodBody } from "@chipin/core/generated/model"
import { isSignInMethodsUnavailable } from "@chipin/core/person"
import {
  disconnectSignInMethodDescription,
  disconnectSignInMethodTitle,
  ONLY_SIGN_IN_METHOD_PILL,
  onlySignInMethodReason,
  resolveSignInConnectUrl,
  SIGN_IN_BROWSER_OPEN_FAILED_MESSAGE,
  signInConnectUnavailableMessage,
  signInProviderLabel,
} from "@chipin/core/sign-in-methods"
import { useQueryClient } from "@tanstack/react-query"
import * as AppleAuthentication from "expo-apple-authentication"
import * as Linking from "expo-linking"
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router"
import * as WebBrowser from "expo-web-browser"
import { useCallback, useRef, useState } from "react"
import { Alert, Platform } from "react-native"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Notice } from "@/components/notice"
import { Screen } from "@/components/screen"
import {
  SettingsGroup,
  SettingsRow,
  SettingsRowSkeleton,
} from "@/components/settings/rows"
import { SkeletonBlock } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  useDeleteV1MeSignInMethodsProvider,
  useGetV1MeSignInMethods,
  usePostV1MeSignInMethodsAppleMobile,
  usePostV1MeSignInMethodsByProviderConnect,
  usePostV1MeSignInMethodsConnectFinish,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import {
  appleConnectRequest,
  CONNECTED_MESSAGE,
  type ConnectReturn,
  connectResultMessage,
  methodDetail,
  readConnectReturn,
  signInMethodErrorMessage,
} from "@/lib/sign-in-methods"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { isAppleSignInCancellation } from "@/session/apple"
import { createNonce, createState } from "@/session/pkce"
import { useSession } from "@/session/use-session"
import { useStackedRows } from "@/theme/layout"
import { radii } from "@/theme/tokens"

const CONNECT_REDIRECT_PATH = "settings/sign-in-methods"
const SKELETON_ROWS = [0, 1] as const
const ACTION_WIDTH = 112
const ACTION_HEIGHT = 44

export default function SignInMethodsScreen() {
  const router = useRouter()
  const stacked = useStackedRows()
  const params = useLocalSearchParams<{ email_connected?: string }>()
  const queryClient = useQueryClient()
  const session = useSession()
  const subscribed = useScreenSubscribed()
  const methodsQuery = useGetV1MeSignInMethods({ query: { subscribed } })
  const startConnect = usePostV1MeSignInMethodsByProviderConnect()
  const connectApple = usePostV1MeSignInMethodsAppleMobile()
  const finishConnect = usePostV1MeSignInMethodsConnectFinish()
  const disconnectMethod = useDeleteV1MeSignInMethodsProvider()
  const [busyProvider, setBusyProvider] = useState<string | null>(null)
  const [message, setMessage] = useState<{
    text: string
    tone: "error" | "success"
  } | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const pendingState = useRef<string | null>(null)
  const redeeming = useRef(new Map<string, Promise<void>>())
  const returnedUrl = Linking.useURL()
  const handledUrl = useRef<string | null>(null)

  const methods = successData(methodsQuery.data?.data)?.methods ?? []
  useFocusEffect(
    useCallback(() => {
      if (params.email_connected === "1") {
        setMessage({ text: CONNECTED_MESSAGE, tone: "success" })
        router.setParams({ email_connected: undefined })
      }
    }, [params.email_connected, router])
  )
  const connectedCount = methods.filter((method) => method.connected).length
  const unavailable =
    methodsQuery.isError && isSignInMethodsUnavailable(methodsQuery.error)

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const handleReturn = useCallback(
    async (url: string) => {
      const expectedState = pendingState.current
      if (expectedState === null) {
        return
      }
      pendingState.current = null

      let outcome: ConnectReturn
      try {
        outcome = readConnectReturn(
          Linking.parse(url).queryParams ?? {},
          expectedState
        )
      } catch (error) {
        setMessage({
          text: signInMethodErrorMessage(error),
          tone: "error",
        })
        return
      }
      if (!outcome.code) {
        setMessage({
          text:
            connectResultMessage(outcome.result) ??
            "Connecting stopped before it finished. Try again.",
          tone: "error",
        })
        return
      }

      const code = outcome.code
      const existing = redeeming.current.get(code)
      if (existing) {
        return
      }
      const promise = (async () => {
        try {
          await finishConnect.mutateAsync({ data: { code } })
          await queryClient.invalidateQueries()
          setMessage({ text: CONNECTED_MESSAGE, tone: "success" })
        } catch (error) {
          setMessage({
            text: signInMethodErrorMessage(error),
            tone: "error",
          })
        }
      })()
      redeeming.current.set(code, promise)
      await promise
    },
    [finishConnect, queryClient]
  )

  useFocusEffect(
    useCallback(() => {
      if (returnedUrl === null || returnedUrl === handledUrl.current) {
        return
      }
      handledUrl.current = returnedUrl
      void handleReturn(returnedUrl)
    }, [returnedUrl, handleReturn])
  )

  const connectThroughBrowser = async (provider: string) => {
    setMessage(null)
    setRowErrors((current) => ({ ...current, [provider]: "" }))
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

      const startUrl = resolveSignInConnectUrl(
        body.start_url,
        session.origin ?? ""
      )
      if (startUrl === null) {
        setRowErrors((current) => ({
          ...current,
          [provider]: signInConnectUnavailableMessage(provider),
        }))
        return
      }
      pendingState.current = expectedState
      let result: WebBrowser.WebBrowserAuthSessionResult
      try {
        result = await WebBrowser.openAuthSessionAsync(startUrl, redirectUri)
      } catch {
        pendingState.current = null
        setRowErrors((current) => ({
          ...current,
          [provider]: SIGN_IN_BROWSER_OPEN_FAILED_MESSAGE,
        }))
        return
      }
      if (result.type !== "success") {
        pendingState.current = null
        return
      }

      await handleReturn(result.url)
    } catch (error) {
      setMessage({ text: signInMethodErrorMessage(error), tone: "error" })
    } finally {
      setBusyProvider(null)
    }
  }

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
      setMessage({ text: CONNECTED_MESSAGE, tone: "success" })
    } catch (error) {
      setMessage({ text: signInMethodErrorMessage(error), tone: "error" })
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
      setMessage({
        text: `${signInProviderLabel(method.provider)} disconnected.`,
        tone: "success",
      })
    } catch (error) {
      setMessage({
        text: signInMethodErrorMessage(error),
        tone: "error",
      })
    } finally {
      setBusyProvider(null)
    }
  }

  const confirmDisconnect = (method: SignInMethodBody) => {
    Alert.alert(
      disconnectSignInMethodTitle(method.provider),
      disconnectSignInMethodDescription(connectedCount),
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void disconnect(method),
          style: "destructive",
          text: `Disconnect ${signInProviderLabel(method.provider)}`,
        },
      ],
      { cancelable: true }
    )
  }

  const refresh = usePullToRefresh([methodsQuery.refetch])

  return (
    <Screen refresh={refresh}>
      <ScreenHeader onBack={goBack} title="Sign-in methods" />

      {message ? <Notice message={message.text} tone={message.tone} /> : null}

      {unavailable ? null : (
        <AppText tone="muted" variant="small">
          Every way you can sign in to this ChipIn account.
        </AppText>
      )}

      {methodsQuery.isLoading ? (
        <SettingsGroup>
          {SKELETON_ROWS.map((line) => (
            <SettingsRowSkeleton
              key={`method-skeleton-${line}`}
              trailing={
                <SkeletonBlock
                  height={ACTION_HEIGHT}
                  radius={radii.control}
                  width={ACTION_WIDTH}
                />
              }
            />
          ))}
        </SettingsGroup>
      ) : null}

      {unavailable ? (
        <AppText tone="muted" variant="small">
          Sign-in methods are not available for this account.
        </AppText>
      ) : null}

      {!methodsQuery.isLoading && methodsQuery.error && !unavailable ? (
        <ErrorNotice
          message={describeError(methodsQuery.error)}
          onRetry={refresh.retry}
        />
      ) : null}

      {!methodsQuery.isLoading && !methodsQuery.error ? (
        <SettingsGroup>
          {methods.map((method) => {
            const onlyMethod = method.connected && connectedCount === 1
            const providerLabel = signInProviderLabel(method.provider)
            const rowError = method.connected
              ? undefined
              : rowErrors[method.provider]
            return (
              <SettingsRow
                badge={onlyMethod ? ONLY_SIGN_IN_METHOD_PILL : undefined}
                detail={methodDetail(method)}
                key={method.provider}
                label={providerLabel}
                note={
                  rowError
                    ? rowError
                    : onlyMethod
                      ? onlySignInMethodReason(method.provider)
                      : undefined
                }
                noteTone={rowError ? "owe" : "muted"}
                right={
                  onlyMethod ? undefined : (
                    <Button
                      disabled={busyProvider !== null}
                      label={`${method.connected ? "Disconnect" : "Connect"} ${providerLabel}`}
                      loading={busyProvider === method.provider}
                      onPress={() => {
                        if (method.connected) {
                          confirmDisconnect(method)
                          return
                        }
                        if (method.provider === "email") {
                          router.push("/settings/email-connect")
                          return
                        }
                        void connect(method.provider)
                      }}
                      style={{ minHeight: ACTION_HEIGHT }}
                      variant="secondary"
                    />
                  )
                }
                stackRight={stacked}
              />
            )
          })}
        </SettingsGroup>
      ) : null}
    </Screen>
  )
}
