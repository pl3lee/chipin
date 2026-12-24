import type { GroupBody } from "@chipin/core/generated/model"
import { INVITE_COPY_FAILED } from "@chipin/core/group-invite"
import { useQueryClient } from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import { SkeletonBlock } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { usePostV1GroupsByGroupIdInviteRotate } from "@/generated/api/client"
import { describeError } from "@/lib/errors"
import { useGroupInviteUrl } from "@/lib/use-invite-url"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"

import { shareGroupInvite } from "./share-group-invite"

export function GroupSettingsInvite({ group }: { group: GroupBody }) {
  const { colors } = useTheme()
  const queryClient = useQueryClient()
  const toast = useToast()
  const rotate = usePostV1GroupsByGroupIdInviteRotate()
  const inviteUrl = useGroupInviteUrl(group.invite_url)
  const [rotateOpen, setRotateOpen] = useState(false)

  const copy = async () => {
    if (!inviteUrl) {
      return
    }
    try {
      await Clipboard.setStringAsync(inviteUrl)
      toast.show({ check: true, message: "Invite link copied." })
    } catch {
      toast.show({ message: INVITE_COPY_FAILED })
    }
  }

  const share = async () => {
    if (!inviteUrl) {
      return
    }
    try {
      await shareGroupInvite(group.name, inviteUrl)
    } catch (error) {
      toast.show({ message: describeError(error) })
    }
  }

  const rotateLink = async () => {
    try {
      await rotate.mutateAsync({ groupId: group.id })
      void queryClient.invalidateQueries()
      toast.show({
        message: "Invite link rotated. The old link no longer works.",
      })
    } catch (error) {
      toast.show({ message: describeError(error) })
    }
  }

  const confirmRotate = () => {
    setRotateOpen(true)
  }

  return (
    <SettingsSection
      description="Anyone signed in with this link can join the group."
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
          {inviteUrl?.replaceAll("/", "/\u200b")}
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
      <ConfirmSheet
        confirmLabel="Rotate link"
        destructive
        message="The current link stops working immediately. Anyone you already invited stays in the group."
        onCancel={() => setRotateOpen(false)}
        onConfirm={() => void rotateLink()}
        title="Rotate the invite link?"
        visible={rotateOpen}
      />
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
