import type { GroupBody } from "@chipin/core/generated/model"
import { absoluteGroupInviteUrl } from "@chipin/core/group-invite"
import { useQueryClient } from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { Alert, Share, View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { SkeletonBlock } from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import { usePostV1GroupsByGroupIdInviteRotate } from "@/generated/api/client"
import { describeError } from "@/lib/errors"
import { useSession } from "@/session/use-session"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"

export function GroupSettingsInvite({ group }: { group: GroupBody }) {
  const { colors } = useTheme()
  const queryClient = useQueryClient()
  const rotate = usePostV1GroupsByGroupIdInviteRotate()
  const { origin } = useSession()
  const inviteUrl = origin
    ? absoluteGroupInviteUrl(group.invite_url, origin)
    : null
  const [message, setMessage] = useState<{
    text: string
    tone: TextTone
  } | null>(null)

  const copy = async () => {
    if (!inviteUrl) {
      return
    }
    setMessage(null)
    try {
      await Clipboard.setStringAsync(inviteUrl)
      setMessage({ text: "Invite link copied.", tone: "muted" })
    } catch {
      setMessage({
        text: "Could not copy the link. Select it and copy manually.",
        tone: "owe",
      })
    }
  }

  const share = async () => {
    if (!inviteUrl) {
      return
    }
    setMessage(null)
    try {
      await Share.share({ message: inviteUrl })
    } catch (error) {
      setMessage({ text: describeError(error), tone: "owe" })
    }
  }

  const rotateLink = async () => {
    setMessage(null)
    try {
      await rotate.mutateAsync({ groupId: group.id })
      void queryClient.invalidateQueries()
      setMessage({
        text: "Invite link rotated. The old link no longer works.",
        tone: "muted",
      })
    } catch (error) {
      setMessage({ text: describeError(error), tone: "owe" })
    }
  }

  const confirmRotate = () => {
    Alert.alert(
      "Rotate the invite link?",
      "The current link stops working immediately. Anyone you already invited stays in the group.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void rotateLink(),
          style: "destructive",
          text: "Rotate link",
        },
      ]
    )
  }

  return (
    <SettingsSection
      description="Anyone signed in who opens this link can join the group. Name-only placeholders can claim themselves."
      title="Invite link"
    >
      <View
        style={{
          backgroundColor: colors.cardAlt,
          borderRadius: radii.control,
          padding: 12,
        }}
      >
        <AppText selectable variant="mono">
          {inviteUrl}
        </AppText>
      </View>

      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <Button
          disabled={!inviteUrl}
          label="Copy"
          onPress={() => void copy()}
          style={{ flex: 1 }}
          variant="secondary"
        />
        <Button
          disabled={!inviteUrl}
          label="Share"
          onPress={() => void share()}
          style={{ flex: 1 }}
          variant="secondary"
        />
      </View>
      <Button
        disabled={rotate.isPending}
        label={rotate.isPending ? "Rotating…" : "Rotate link"}
        onPress={confirmRotate}
        variant="secondary"
      />

      {message ? (
        <AppText tone={message.tone} variant="small">
          {message.text}
        </AppText>
      ) : null}
    </SettingsSection>
  )
}

export function GroupSettingsInviteSkeleton() {
  return (
    <SettingsSectionSkeleton>
      <SkeletonBlock height={44} radius={radii.control} width="100%" />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <ButtonSkeleton />
        </View>
        <View style={{ flex: 1 }}>
          <ButtonSkeleton />
        </View>
      </View>
      <ButtonSkeleton />
    </SettingsSectionSkeleton>
  )
}
