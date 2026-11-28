import { Stack, useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { Button } from "@/components/button"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { inviteToken } from "@/lib/group-invite"

export default function JoinGroupScreen() {
  const router = useRouter()
  const [value, setValue] = useState("")
  const token = inviteToken(value)
  const typed = value.trim().length > 0

  return (
    <>
      <Stack.Screen options={{ presentation: "modal" }} />
      <Screen>
        <ScreenHeader
          right={
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() =>
                router.canGoBack()
                  ? router.back()
                  : router.replace("/(tabs)/groups")
              }
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <AppText tone="accent" variant="heading">
                Cancel
              </AppText>
            </Pressable>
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

        <TextField
          autoCapitalize="none"
          autoFocus
          label="Invite link or token"
          onChangeText={setValue}
          placeholder="https://chipin.example.com/join/…"
          returnKeyType="go"
          value={value}
        />

        {typed && !token ? (
          <AppText tone="owe" variant="small">
            That is not an invite link or token.
          </AppText>
        ) : null}

        <Button
          disabled={token === null}
          label="Continue"
          onPress={() => {
            if (token) {
              router.push(`/join/${token}`)
            }
          }}
        />
      </Screen>
    </>
  )
}
