import * as Clipboard from "expo-clipboard"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  decideInviteLink,
  inviteServerHref,
  pastedInvite,
} from "@/lib/invite-server"
import { useSession } from "@/session/use-session"

export default function JoinGroupScreen() {
  const router = useRouter()
  const { pasted } = useLocalSearchParams<{ pasted?: string }>()
  const session = useSession()
  const [value, setValue] = useState(pasted ?? "")
  const [pasteError, setPasteError] = useState<string | null>(null)
  const invite = pastedInvite(value)
  const typed = value.trim().length > 0

  const proceed = () => {
    if (!invite) {
      return
    }
    if (invite.origin) {
      const target = { origin: invite.origin, token: invite.token }
      if (decideInviteLink(target, session).kind === "confirm") {
        router.push(inviteServerHref(target))
        return
      }
    }
    router.replace({
      params: { pasted: value.trim(), token: invite.token },
      pathname: "/join/[token]",
    })
  }

  const paste = async () => {
    try {
      setValue(await Clipboard.getStringAsync())
      setPasteError(null)
    } catch {
      setPasteError("Could not read the clipboard. Enter the invite link here.")
    }
  }

  return (
    <Screen>
      <ScreenHeader
        right={
          <HeaderAction
            accessibilityLabel="Cancel"
            label="Cancel"
            onPress={() =>
              router.canGoBack()
                ? router.back()
                : router.replace("/(tabs)/groups")
            }
          />
        }
        title="Join a group"
      />

      <View style={{ gap: 6 }}>
        <AppText variant="body">Paste the invite link.</AppText>
        <AppText tone="muted" variant="small">
          It looks like chipin.example.com/join/… The person inviting you can
          copy it from the group's settings.
        </AppText>
      </View>

      <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 8 }}>
        <TextField
          autoCapitalize="none"
          autoComplete="off"
          autoFocus
          keyboardType="url"
          label="Invite link or token"
          onChangeText={(text) => {
            setValue(text)
            setPasteError(null)
          }}
          onSubmitEditing={proceed}
          placeholder="https://chipin.example.com/join/…"
          returnKeyType="go"
          style={{ flex: 1 }}
          value={value}
        />
        <Button label="Paste" onPress={() => void paste()} variant="ghost" />
      </View>

      {pasteError || (typed && !invite) ? (
        <AppText tone="owe" variant="small">
          {pasteError ?? "That is not an invite link or token."}
        </AppText>
      ) : null}

      <Button disabled={invite === null} label="Continue" onPress={proceed} />
    </Screen>
  )
}
