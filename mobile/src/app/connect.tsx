import { useFocusEffect, useLocalSearchParams } from "expo-router"
import { useCallback, useRef, useState } from "react"
import { AccessibilityInfo, BackHandler, View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { FormFooter } from "@/components/form-footer"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { Notice } from "@/components/notice"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { TextLink } from "@/components/text-link"
import type { ConnectFailure } from "@/lib/connect-form"
import {
  describeConnectFailure,
  describeServerAddress,
} from "@/lib/connect-form"
import { defaultServerUrl, isReleaseBuild } from "@/lib/runtime-config"
import { ServerCheckError } from "@/lib/server-check"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"

type Busy = "custom" | "official" | null

export default function ConnectScreen() {
  const { connect } = useSessionActions()
  const params = useLocalSearchParams<{ ownServer?: string }>()
  const officialOrigin = defaultServerUrl
  const [address, setAddress] = useState("")
  const [ownServer, setOwnServer] = useState(
    officialOrigin === null || params.ownServer === "1"
  )
  const requestActive = useRef(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<ConnectFailure | null>(null)
  const typed = describeServerAddress(address, { release: isReleaseBuild })
  const showOfficial = officialOrigin !== null && !ownServer
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardHeight)

  const run = async (input: string, kind: Exclude<Busy, null>) => {
    if (requestActive.current) {
      return
    }
    requestActive.current = true
    setError(null)
    setBusy(kind)
    try {
      await connect(input)
    } catch (caught) {
      const failure = describeConnectFailure(caught)
      if (kind === "custom") {
        AccessibilityInfo.announceForAccessibility(failure.message)
      }
      setError({
        ...failure,
        retryable:
          failure.retryable ||
          (caught instanceof ServerCheckError &&
            caught.result.status === "unreachable"),
      })
    } finally {
      requestActive.current = false
      setBusy(null)
    }
  }

  const submitAddress = () => {
    if (address.trim() !== "" && typed.httpsError === null) {
      void run(address, "custom")
    }
  }

  const continueToOfficial = () => {
    if (officialOrigin !== null) {
      void run(officialOrigin, "official")
    }
  }

  const changeAddress = (value: string) => {
    setAddress(value)
    setError(null)
  }

  const useOwnServer = () => {
    setError(null)
    setOwnServer(true)
  }

  const useOfficialServer = () => {
    setError(null)
    setOwnServer(false)
  }

  useFocusEffect(
    useCallback(() => {
      if (!ownServer || officialOrigin === null) {
        return undefined
      }
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          if (requestActive.current) return true
          setOwnServer(false)
          setError(null)
          return true
        }
      )
      return () => subscription.remove()
    }, [ownServer])
  )

  return (
    <Screen
      header={
        <View style={{ gap: 10 }}>
          <AppText variant="display">Connect to your server</AppText>
          <AppText tone="muted">
            {showOfficial
              ? "ChipIn runs on the official server. Continue, or connect to your own."
              : "ChipIn runs on your own server. Enter its address."}
          </AppText>
        </View>
      }
      footer={
        showOfficial ? (
          <FormFooter>
            <Button
              label="Continue"
              loading={busy === "official"}
              onPress={continueToOfficial}
            />
            <Button
              disabled={busy !== null}
              label="Use my own server"
              onPress={useOwnServer}
              variant="ghost"
            />
          </FormFooter>
        ) : (
          <FormFooter>
            <Button
              disabled={address.trim() === "" || typed.httpsError !== null}
              label="Connect"
              loading={busy === "custom"}
              onPress={submitAddress}
            />
            {officialOrigin !== null ? (
              <Button
                disabled={busy !== null}
                label="Use the official server"
                onPress={useOfficialServer}
                variant="ghost"
              />
            ) : null}
          </FormFooter>
        )
      }
      scrollRef={scrollRef}
    >
      {showOfficial && officialOrigin !== null ? (
        <View style={{ gap: 4 }}>
          <AppText variant="heading">{serverHost(officialOrigin)}</AppText>
          <AppText tone="muted" variant="small">
            Official ChipIn server
          </AppText>
        </View>
      ) : (
        <View onLayout={remember("address")} style={{ gap: 14 }}>
          <TextField
            autoFocus
            editable={busy === null}
            error={typed.httpsError ?? error?.message}
            keyboardType="url"
            label="Server address"
            onBlur={releaseOnBlur("address")}
            onChangeText={changeAddress}
            onFocus={revealOnFocus("address")}
            onSubmitEditing={submitAddress}
            placeholder="chipin.example.com"
            returnKeyType="go"
            value={address}
          />
          {error?.retryable ? (
            <TextLink onPress={submitAddress} tone="accent">
              Retry
            </TextLink>
          ) : null}
          {typed.insecure ? (
            <Notice
              message="Traffic to this server is not encrypted."
              tone="info"
            />
          ) : null}
          <AppText tone="muted" variant="caption">
            Your server address is saved on this device, and you can change it
            later.
          </AppText>
        </View>
      )}

      {error && showOfficial ? (
        <ErrorNotice
          message={error.message}
          onRetry={error.retryable ? continueToOfficial : undefined}
          retryLabel="Retry"
        />
      ) : null}

      {showOfficial ? (
        <AppText tone="muted" variant="caption">
          Your server address is saved on this device, and you can change it
          later.
        </AppText>
      ) : null}
    </Screen>
  )
}
