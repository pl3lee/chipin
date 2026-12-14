import type { GroupBody } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Alert, View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { SkeletonText } from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import { useToast } from "@/components/toast"
import {
  useDeleteV1GroupsByGroupId,
  usePostV1GroupsByGroupIdArchive,
  usePostV1GroupsByGroupIdUnarchive,
} from "@/generated/api/client"
import { describeError } from "@/lib/errors"

import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"

export function GroupSettingsDanger({
  group,
  onDeleted,
}: {
  group: GroupBody
  onDeleted: () => void
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const remove = useDeleteV1GroupsByGroupId()
  const archive = usePostV1GroupsByGroupIdArchive()
  const unarchive = usePostV1GroupsByGroupIdUnarchive()
  const [message, setMessage] = useState<{
    text: string
    tone: TextTone
  } | null>(null)
  const isArchived = group.archived_at !== null
  const isArchiving = archive.isPending || unarchive.isPending

  const setArchived = async (archived: boolean) => {
    setMessage(null)
    try {
      if (archived) {
        await archive.mutateAsync({ groupId: group.id })
      } else {
        await unarchive.mutateAsync({ groupId: group.id })
      }
      void queryClient.invalidateQueries()
      if (archived) {
        toast.show({
          actions: [{ label: "Undo", onPress: () => void setArchived(false) }],
          message: `Archived ${group.name}.`,
        })
      }
    } catch (error) {
      setMessage({ text: describeError(error), tone: "owe" })
    }
  }

  const deleteGroup = async () => {
    setMessage(null)
    try {
      await remove.mutateAsync({ groupId: group.id })
      void queryClient.invalidateQueries()
      onDeleted()
    } catch (error) {
      setMessage({ text: describeError(error), tone: "owe" })
    }
  }

  const confirmDelete = () => {
    Alert.alert(
      `Delete ${group.name} permanently?`,
      "Every expense, comment and receipt in this group is removed. This cannot be undone.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void deleteGroup(),
          style: "destructive",
          text: "Delete group",
        },
      ]
    )
  }

  return (
    <SettingsSection
      description="Archiving keeps every expense but hides the group from your lists. Deleting is permanent."
      title="Danger zone"
    >
      <View style={{ gap: 8 }}>
        <AppText variant="small">
          {isArchived ? "Unarchive this group" : "Archive this group"}
        </AppText>
        <AppText tone="muted" variant="caption">
          {isArchived
            ? "It comes back to your active groups."
            : "You can unarchive it any time."}
        </AppText>
        <Button
          disabled={isArchiving}
          label={
            isArchiving
              ? "Working…"
              : isArchived
                ? "Unarchive group"
                : "Archive group"
          }
          onPress={() => void setArchived(!isArchived)}
          variant="secondary"
        />
      </View>

      <View style={{ gap: 8 }}>
        <AppText variant="small">Delete this group</AppText>
        <AppText tone="muted" variant="caption">
          Only possible when every balance is zero.
        </AppText>
        <Button
          disabled={remove.isPending}
          label={remove.isPending ? "Deleting…" : "Delete group"}
          onPress={confirmDelete}
          variant="destructive"
        />
      </View>

      {message ? (
        <AppText tone={message.tone} variant="small">
          {message.text}
        </AppText>
      ) : null}
    </SettingsSection>
  )
}

export function GroupSettingsDangerSkeleton() {
  return (
    <SettingsSectionSkeleton>
      {[0, 1].map((line) => (
        <View key={`danger-skeleton-${line}`} style={{ gap: 8 }}>
          <SkeletonText variant="small" width={150} />
          <SkeletonText variant="caption" width="55%" />
          <ButtonSkeleton width={140} />
        </View>
      ))}
    </SettingsSectionSkeleton>
  )
}
