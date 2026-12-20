import type { GroupBody } from "@chipin/core/generated/model"
import { groupDeleteState } from "@chipin/core/group-archive"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import { SkeletonText } from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import { useDeleteV1GroupsByGroupId } from "@/generated/api/client"
import { describeError } from "@/lib/errors"

import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"
import { useGroupArchive } from "./use-group-archive"

export function GroupSettingsDanger({
  balancesSettled,
  group,
  onDeleted,
  onOpenBalances,
}: {
  balancesSettled: boolean
  group: GroupBody
  onDeleted: () => void
  onOpenBalances: () => void
}) {
  const queryClient = useQueryClient()
  const remove = useDeleteV1GroupsByGroupId()
  const { isPending: isArchiving, setArchived } = useGroupArchive(group)
  const [message, setMessage] = useState<{
    text: string
    tone: TextTone
  } | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const isArchived = group.archived_at !== null
  const deleteState = groupDeleteState({
    archived: isArchived,
    balancesSettled,
  })

  const deleteGroup = async () => {
    if (!deleteState.allowed || isArchiving || remove.isPending) {
      return
    }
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
    setDeleteOpen(true)
  }

  return (
    <SettingsSection
      description="Archiving hides the group; deleting is permanent."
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
          {deleteState.hint}
        </AppText>
        {!deleteState.allowed ? (
          <Button
            label="View balances"
            onPress={onOpenBalances}
            variant="secondary"
          />
        ) : null}
        <Button
          disabled={isArchiving || remove.isPending || !deleteState.allowed}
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
      <ConfirmSheet
        confirmLabel="Delete group"
        destructive
        message="Every expense, comment and receipt in this group is removed. This cannot be undone."
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => void deleteGroup()}
        title={`Delete ${group.name} permanently?`}
        visible={deleteOpen && deleteState.allowed}
      />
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
