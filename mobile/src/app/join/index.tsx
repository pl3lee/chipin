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
import { useGetV1InvitesByToken } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import {
  decideInviteLink,
  inviteServerHref,
  pastedInvite,
} from "@/lib/invite-server"
import { serverHost } from "@/lib/server-url"
import { useSession } from "@/session/use-session"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export default function JoinGroupScreen() {
  const router = useRouter()
  const { pasted } = useLocalSearchParams<{ pasted?: string }>()
  const session = useSession()
  const { colors } = useTheme()
  const [value, setValue] = useState(pasted ?? "")
  const [pasteError, setPasteError] = useState<string | null>(null)
  const invite = pastedInvite(value)
  const typed = value.trim().length > 0

  const target = invite?.origin
    ? { origin: invite.origin, token: invite.token }
    : null
  const anotherServer =
    target !== null && decideInviteLink(target, session).kind === "confirm"
  const inviteOrigin = invite?.origin ?? session.origin
  const inviteHost = inviteOrigin ? serverHost(inviteOrigin) : ""

  const inviteQuery = useGetV1InvitesByToken(invite?.token ?? "", {
    query: {
      enabled:
        invite !== null &&
        !anotherServer &&
        session.origin !== null &&
        session.token !== null,
      retry: false,
    },
  })
  const invitedGroup = successData(inviteQuery.data?.data)?.group

  const proceed = () => {
    if (!invite) {
      return
    }
    if (invite.origin) {
      const linkTarget = { origin: invite.origin, token: invite.token }
      if (decideInviteLink(linkTarget, session).kind === "confirm") {
        router.push(inviteServerHref(linkTarget))
        return
      }
    }
    router.replace({
      params: { pasted: value.trim(), token: invite.token },
      pathname: "/join/[token]",
    })
  }

  const continueLabel =
    anotherServer && invite?.origin
      ? `Continue to ${serverHost(invite.origin)}`
      : "Continue"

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

      <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 8 }}>
        <TextField
          autoCapitalize="none"
          autoComplete="off"
          autoFocus
          hint="Paste the invite link. It works whether or not you are signed in."
          keyboardType="url"
          label="Invite link"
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

      {invite ? (
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.card,
            borderWidth: 1,
            gap: 4,
            padding: 12,
          }}
        >
          <AppText variant="heading">
            {anotherServer || !invitedGroup
              ? `Invite on ${inviteHost}`
              : `Invite to ${invitedGroup.name}`}
          </AppText>
          {anotherServer ? (
            <AppText tone="muted" variant="small">
              This is a different server. You will sign in there, and nothing is
              sent from this one.
            </AppText>
          ) : (
            <AppText tone="muted" variant="small">
              on {inviteHost}
            </AppText>
          )}
        </View>
      ) : null}

      <Button
        disabled={invite === null}
        label={continueLabel}
        onPress={proceed}
      />
    </Screen>
  )
}
