import type {
  GroupBalancesResponseBody,
  GroupBody,
  GroupMemberBody,
} from "@chipin/core/generated/model"
import {
  canRemoveMember,
  memberBalanceParts,
  memberSettleTarget,
} from "@chipin/core/member-balance"
import { displayName, PLACEHOLDER_STATUS_LABEL } from "@chipin/core/person"
import type { SectionState } from "@chipin/core/section-error"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import { Divider } from "@/components/divider"
import { ActionSheet } from "@/components/groups/action-sheet"
import { Money } from "@/components/money"
import { ReportFormSheet } from "@/components/report-form-sheet"
import { SectionError } from "@/components/section-error"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import { TextField } from "@/components/text-field"
import { useBlockPerson } from "@/components/use-block-person"
import {
  useDeleteV1GroupsByGroupIdMembersByPersonId,
  useGetV1Blocks,
  usePostV1GroupsByGroupIdMembers,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { PERSON_SEARCH_HEIGHT, PersonSearch } from "./person-search"
import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"

const MEMBER_ROW: ViewStyle = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: 10,
  paddingVertical: 8,
}
const MEMBER_ACTION: ViewStyle = {
  alignItems: "center",
  alignSelf: "flex-start",
  borderRadius: radii.control,
  borderWidth: 1,
  justifyContent: "center",
  minHeight: 44,
  paddingHorizontal: 12,
}
const MEMBER_AVATAR_SIZE = 34
const MEMBER_SEARCH_GAP = 8

type NewPerson = {
  email: string
  name: string
}

export function GroupSettingsMembers({
  balances,
  group,
  meId,
  onLeft,
  onOpenBalances,
  onSettleUp,
}: {
  balances: SectionState<GroupBalancesResponseBody>
  group: GroupBody
  meId: string
  onLeft: () => void
  onOpenBalances: () => void
  onSettleUp: (personId: string | null) => void
}) {
  const { colors } = useTheme()
  const queryClient = useQueryClient()
  const addMember = usePostV1GroupsByGroupIdMembers()
  const removeMember = useDeleteV1GroupsByGroupIdMembersByPersonId()
  const blocksQuery = useGetV1Blocks()
  const { confirmBlock, unblock } = useBlockPerson()
  const members = group.members ?? []
  const me = members.find((member) => member.id === meId)
  const balancesData = balances.state === "ready" ? balances.data : null
  const myBalances = balancesData?.members?.find(
    (entry) => entry.person.id === meId
  )?.balances
  const canLeave = canRemoveMember(myBalances)

  const [newPerson, setNewPerson] = useState<NewPerson | null>(null)
  const [searchKey, setSearchKey] = useState(0)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [removeTarget, setRemoveTarget] = useState<GroupMemberBody | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [actionMember, setActionMember] = useState<GroupMemberBody | null>(null)
  const [reportMember, setReportMember] = useState<GroupMemberBody | null>(null)
  const [message, setMessage] = useState<{
    text: string
    tone: TextTone
  } | null>(null)

  const add = async (
    input: { person_id: string } | { email?: string; name: string }
  ) => {
    setMessage(null)
    try {
      const response = await addMember.mutateAsync({
        data: input,
        groupId: group.id,
      })
      if (response.status !== 200) {
        throw new Error("The member could not be added.")
      }

      await queryClient.invalidateQueries()
      setNewPerson(null)
      setSearchKey((value) => value + 1)
    } catch (error) {
      setMessage({
        text: describeError(error, "The member could not be added."),
        tone: "owe",
      })
    }
  }

  const remove = async (member: GroupMemberBody, leaving: boolean) => {
    setPendingId(member.id)
    setMessage(null)
    try {
      await removeMember.mutateAsync({
        groupId: group.id,
        personId: member.id,
      })
      await queryClient.invalidateQueries()
      if (leaving) {
        onLeft()
      }
    } catch (error) {
      setMessage({ text: describeError(error), tone: "owe" })
    } finally {
      setPendingId(null)
    }
  }

  const confirmRemove = (member: GroupMemberBody) => {
    setMessage(null)
    setRemoveTarget(member)
  }

  const confirmLeave = () => {
    if (!me) {
      return
    }

    setMessage(null)
    setLeaveOpen(true)
  }

  return (
    <SettingsSection
      action={
        <AppText tone="muted" variant="caption">
          {pluralize(members.length, "person", "people")}
        </AppText>
      }
      description="Remove and leave are possible when every balance is zero."
      title="Members"
    >
      {balances.state === "failed" ? (
        <SectionError
          onRetry={balances.retry}
          retrying={balances.retrying}
          section="balances"
        />
      ) : null}
      {members.map((member, index) => {
        const isMe = member.id === meId
        const memberEntry = balancesData?.members?.find(
          (entry) => entry.person.id === member.id
        )
        const memberBalances = memberEntry?.balances
        const canRemove = canRemoveMember(memberBalances)
        const settleTarget = memberSettleTarget({
          debts: balancesData?.debts,
          meId,
          memberId: member.id,
        })

        return (
          <View key={member.id}>
            {index > 0 ? <Divider /> : null}
            <View style={MEMBER_ROW}>
              <Avatar
                id={member.id}
                isPlaceholder={member.is_placeholder}
                name={member.name}
                size={MEMBER_AVATAR_SIZE}
              />
              <View style={{ flex: 1 }}>
                <AppText numberOfLines={1} variant="small">
                  {displayName(member, meId)}
                </AppText>
                <AppText numberOfLines={2} tone="muted" variant="caption">
                  {member.email || PLACEHOLDER_STATUS_LABEL}
                </AppText>
                {balancesData ? (
                  <AppText tone="muted" variant="caption">
                    {memberBalanceParts(member, memberBalances, meId).map(
                      (part) =>
                        part.type === "money" ? (
                          <Money
                            amountMinor={part.amountMinor}
                            currency={part.currency}
                            key={part.currency}
                            tone={part.tone}
                            variant="caption"
                          />
                        ) : (
                          part.value
                        )
                    )}
                  </AppText>
                ) : null}
                {balancesData && memberEntry && !canRemove ? (
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() =>
                      settleTarget.kind === "mine"
                        ? onSettleUp(null)
                        : settleTarget.kind === "person"
                          ? onSettleUp(member.id)
                          : onOpenBalances()
                    }
                    style={({ pressed }) => ({
                      alignSelf: "flex-start",
                      justifyContent: "center",
                      minHeight: 44,
                      opacity: pressed ? 0.6 : 1,
                    })}
                  >
                    <AppText tone="accent" variant="caption">
                      Settle up
                    </AppText>
                  </Pressable>
                ) : null}
              </View>
              {isMe ? (
                <Pressable
                  accessibilityLabel="Leave group"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canLeave }}
                  disabled={!canLeave || pendingId === member.id}
                  onPress={confirmLeave}
                  style={({ pressed }) => ({
                    ...MEMBER_ACTION,
                    borderColor: colors.border,
                    opacity: pressed ? 0.6 : canLeave ? 1 : 0.5,
                  })}
                >
                  <AppText tone={canLeave ? "accent" : "muted"} variant="small">
                    Leave group
                  </AppText>
                </Pressable>
              ) : (
                <View style={{ flexDirection: "row", gap: 4 }}>
                  <Pressable
                    accessibilityLabel={`Remove ${displayName(member, meId)}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canRemove }}
                    disabled={!canRemove || pendingId === member.id}
                    onPress={() => confirmRemove(member)}
                    style={({ pressed }) => ({
                      ...MEMBER_ACTION,
                      borderColor: colors.border,
                      opacity: pressed ? 0.6 : canRemove ? 1 : 0.5,
                    })}
                  >
                    <AppText tone={canRemove ? "owe" : "muted"} variant="small">
                      Remove
                    </AppText>
                  </Pressable>
                  {!member.is_placeholder && !member.is_deleted ? (
                    <Pressable
                      accessibilityLabel={`More actions for ${displayName(member, meId)}`}
                      accessibilityRole="button"
                      onPress={() => setActionMember(member)}
                      style={({ pressed }) => ({
                        alignItems: "center",
                        height: 44,
                        justifyContent: "center",
                        opacity: pressed ? 0.6 : 1,
                        width: 44,
                      })}
                    >
                      <AppText>⋯</AppText>
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>
          </View>
        )
      })}

      <View style={{ gap: MEMBER_SEARCH_GAP }}>
        <AppText tone="muted" variant="caption">
          Add a member
        </AppText>
        <PersonSearch
          excludeIds={members.map((member) => member.id)}
          inputLabel="Search or add people"
          key={searchKey}
          placeholder="Search people"
          onCreate={(name) => {
            setNewPerson({ email: "", name })
            setMessage(null)
          }}
          onSelect={(person) => void add({ person_id: person.id })}
        />
      </View>

      {newPerson ? (
        <View
          style={{
            backgroundColor: colors.cardAlt,
            borderRadius: 10,
            gap: 10,
            padding: 12,
          }}
        >
          <TextField
            autoCapitalize="words"
            label="Name"
            onChangeText={(value) =>
              setNewPerson((current) =>
                current ? { ...current, name: value } : current
              )
            }
            value={newPerson.name}
          />
          <TextField
            autoCapitalize="none"
            hint="A matching Google sign-in claims this placeholder later."
            keyboardType="email-address"
            label="Email (optional)"
            onChangeText={(value) =>
              setNewPerson((current) =>
                current ? { ...current, email: value } : current
              )
            }
            placeholder="them@example.com"
            value={newPerson.email}
          />
          <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
            <Button
              disabled={
                addMember.isPending || newPerson.name.trim().length === 0
              }
              label={addMember.isPending ? "Adding…" : "Add placeholder"}
              onPress={() =>
                void add({
                  ...(newPerson.email.trim()
                    ? { email: newPerson.email.trim() }
                    : {}),
                  name: newPerson.name.trim(),
                })
              }
              variant="secondary"
            />
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setNewPerson(null)}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <AppText tone="muted" variant="small">
                Cancel
              </AppText>
            </Pressable>
          </View>
        </View>
      ) : null}

      {message ? (
        <AppText tone={message.tone} variant="small">
          {message.text}
        </AppText>
      ) : null}
      <ConfirmSheet
        confirmLabel="Remove"
        destructive
        message="They lose access to this group's expenses. Their past expenses stay on the ledger."
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) {
            void remove(removeTarget, false)
          }
        }}
        title={`Remove ${removeTarget?.name ?? "member"}?`}
        visible={removeTarget !== null}
      />
      <ActionSheet
        actions={
          actionMember
            ? [
                {
                  label: `Report ${displayName(actionMember, meId)}`,
                  onPress: () => setReportMember(actionMember),
                },
                ...((successData(blocksQuery.data?.data)?.blocked ?? []).some(
                  (person) => person.id === actionMember.id
                )
                  ? [
                      {
                        label: `Unblock ${displayName(actionMember, meId)}`,
                        onPress: () =>
                          void unblock(
                            actionMember.id,
                            displayName(actionMember, meId)
                          ),
                      },
                    ]
                  : [
                      {
                        label: `Block ${displayName(actionMember, meId)}`,
                        onPress: () =>
                          confirmBlock(
                            actionMember.id,
                            displayName(actionMember, meId)
                          ),
                      },
                    ]),
              ]
            : []
        }
        onClose={() => setActionMember(null)}
        visible={actionMember !== null}
      />
      {reportMember ? (
        <ReportFormSheet
          displayName={reportMember.name}
          kind="person"
          onClose={() => setReportMember(null)}
          targetId={reportMember.id}
          visible={reportMember !== null}
        />
      ) : null}
      <ConfirmSheet
        confirmLabel="Leave group"
        destructive
        message="You lose access to its expenses and balances. You can rejoin with an invite link."
        onCancel={() => setLeaveOpen(false)}
        onConfirm={() => {
          if (me) {
            void remove(me, true)
          }
        }}
        title={`Leave ${group.name}?`}
        visible={leaveOpen}
      />
    </SettingsSection>
  )
}

export function GroupSettingsMembersSkeleton() {
  return (
    <SettingsSectionSkeleton>
      {[0, 1].map((line) => (
        <View key={`member-skeleton-${line}`}>
          {line > 0 ? <Divider /> : null}
          <View style={MEMBER_ROW}>
            <SkeletonCircle size={MEMBER_AVATAR_SIZE} />
            <View style={{ flex: 1, gap: 2 }}>
              <SkeletonText variant="small" width="45%" />
              <SkeletonText variant="caption" width="65%" />
            </View>
          </View>
        </View>
      ))}

      <View style={{ gap: MEMBER_SEARCH_GAP }}>
        <SkeletonText variant="caption" width={88} />
        <SkeletonBlock
          height={PERSON_SEARCH_HEIGHT}
          radius={radii.control}
          width="100%"
        />
      </View>
    </SettingsSectionSkeleton>
  )
}
