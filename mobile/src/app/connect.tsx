import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { describeError } from "@/lib/errors"
import { normalizeServerUrl } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"

export default function ConnectScreen() {
  const { connect } = useSessionActions()
  const [address, setAddress] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [insecure, setInsecure] = useState(false)

  const changeAddress = (value: string) => {
    setAddress(value)
    setError(null)
    try {
      setInsecure(normalizeServerUrl(value).insecure)
    } catch {
      setInsecure(false)
    }
  }

  const submit = async () => {
    if (busy) {
      return
    }
    setError(null)
    setBusy(true)
    try {
      await connect(address)
    } catch (caught) {
      setError(describeError(caught, "Could not connect to that server."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen contentStyle={{ justifyContent: "center" }}>
      <View style={{ gap: 10 }}>
        <AppText variant="display">Connect to your server</AppText>
        <AppText tone="muted">
          ChipIn runs on your own server. Enter its address.
        </AppText>
      </View>

      <View style={{ gap: 14 }}>
        <TextField
          autoFocus
          error={error}
          hint="For example chipin.example.com"
          keyboardType="url"
          label="Server address"
          onChangeText={changeAddress}
          onSubmitEditing={() => void submit()}
          placeholder="chipin.example.com"
          returnKeyType="go"
          value={address}
        />
        {insecure ? (
          <AppText tone="owe" variant="small">
            Traffic to this server is not encrypted.
          </AppText>
        ) : null}
        <Button
          disabled={address.trim() === ""}
          label="Connect"
          loading={busy}
          onPress={() => void submit()}
        />
      </View>

      <AppText tone="muted" variant="caption">
        Your server address is saved on this device, and you can change it
        later.
      </AppText>
    </Screen>
  )
}
