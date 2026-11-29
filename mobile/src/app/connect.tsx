import { useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { describeServerAddress } from "@/lib/connect-form"
import { describeError } from "@/lib/errors"
import { defaultServerUrl, isReleaseBuild } from "@/lib/runtime-config"
import { ServerCheckError } from "@/lib/server-check"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"

type Busy = "custom" | "official" | null

type ConnectError = {
  message: string
  retryable: boolean
}

export default function ConnectScreen() {
  const { connect } = useSessionActions()
  const params = useLocalSearchParams<{ ownServer?: string }>()
  const officialOrigin = defaultServerUrl
  const [address, setAddress] = useState("")
  const [ownServer, setOwnServer] = useState(
    officialOrigin === null || params.ownServer === "1"
  )
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<ConnectError | null>(null)
  const typed = describeServerAddress(address, { release: isReleaseBuild })
  const showOfficial = officialOrigin !== null && !ownServer

  const run = async (input: string, kind: Exclude<Busy, null>) => {
    if (busy !== null) {
      return
    }
    setError(null)
    setBusy(kind)
    try {
      await connect(input)
    } catch (caught) {
      setError({
        message:
          caught instanceof ServerCheckError
            ? caught.message
            : describeError(caught, "Could not connect to that server."),
        retryable: caught instanceof ServerCheckError && caught.retryable,
      })
    } finally {
      setBusy(null)
    }
  }

  const submitAddress = () => void run(address, "custom")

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
    setAddress("")
    setError(null)
    setOwnServer(false)
  }

  return (
    <Screen contentStyle={{ justifyContent: "center" }}>
      <View style={{ gap: 10 }}>
        <AppText variant="display">Connect to your server</AppText>
        <AppText tone="muted">
          {showOfficial
            ? "ChipIn runs on the official server. Continue, or connect to your own."
            : "ChipIn runs on your own server. Enter its address."}
        </AppText>
      </View>

      {showOfficial && officialOrigin !== null ? (
        <View style={{ gap: 14 }}>
          <View style={{ gap: 4 }}>
            <AppText variant="heading">{serverHost(officialOrigin)}</AppText>
            <AppText tone="muted" variant="small">
              Official ChipIn server
            </AppText>
          </View>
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
        </View>
      ) : (
        <View style={{ gap: 14 }}>
          <TextField
            autoFocus
            error={typed.httpsError}
            hint="For example chipin.example.com"
            keyboardType="url"
            label="Server address"
            onChangeText={changeAddress}
            onSubmitEditing={submitAddress}
            placeholder="chipin.example.com"
            returnKeyType="go"
            value={address}
          />
          {typed.insecure ? (
            <AppText tone="owe" variant="small">
              Traffic to this server is not encrypted.
            </AppText>
          ) : null}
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
        </View>
      )}

      {error ? (
        <ErrorNotice
          message={error.message}
          onRetry={error.retryable ? continueToOfficial : undefined}
          retryLabel="Retry"
        />
      ) : null}

      <AppText tone="muted" variant="caption">
        Your server address is saved on this device, and you can change it
        later.
      </AppText>
    </Screen>
  )
}
