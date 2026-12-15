import type {
  GroupBalancesResponseBody,
  GroupBody,
  GroupMemberBody,
} from "@chipin/core/generated/model"
import {
  canRemoveMember,
  memberBalanceParts,
} from "@chipin/core/member-balance"
import { displayName } from "@chipin/core/person"
import type { SectionState } from "@chipin/core/section-error"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Alert, Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Button, ButtonSkeleton } from "@/components/button"
import { Divider } from "@/components/divider"
import { Money } from "@/components/money"
import { SectionError } from "@/components/section-error"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  useDeleteV1GroupsByGroupIdMembersByPersonId,
  usePostV1GroupsByGroupIdMembers,
} from "@/generated/api/client"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { PERSON_SEARCH_HEIGHT, PersonSearch } from "./person-search"
import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"

const MEMBER_ROW: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 10,
  paddingVertical: 8,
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
      setMessage({ text: describeError(error), tone: "owe" })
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
    Alert.alert(
      `Remove ${member.name}?`,
      "They lose access to this group's expenses. Their past expenses stay on the ledger.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void remove(member, false),
          style: "destructive",
          text: "Remove",
        },
      ]
    )
  }

  const confirmLeave = () => {
    if (!me) {
      return
    }

    setMessage(null)
    Alert.alert(
      `Leave ${group.name}?`,
      "You lose access to its expenses and balances. You can rejoin with an invite link.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void remove(me, true),
          style: "destructive",
          text: "Leave group",
        },
      ]
    )
  }

  return (
    <SettingsSection
      action={
        <AppText tone="muted" variant="caption">
          {pluralize(members.length, "person", "people")}
        </AppText>
      }
      description="A member leaves or is removed only when their balance in every currency is zero."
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
        const debtInvolvesMe = (balancesData?.debts ?? []).some(
          (debt) =>
            (debt.from.id === meId && debt.to.id === member.id) ||
            (debt.to.id === meId && debt.from.id === member.id)
        )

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
                <AppText numberOfLines={1} tone="muted" variant="caption">
                  {member.email
                    ? member.email +
                      (member.is_placeholder ? " · placeholder" : "")
                    : "Placeholder · not signed in yet"}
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
                      isMe
                        ? onSettleUp(null)
                        : debtInvolvesMe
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
              {isMe ? null : (
                <Pressable
                  accessibilityLabel={`Remove ${displayName(member, meId)}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canRemove }}
                  disabled={!canRemove || pendingId === member.id}
                  hitSlop={8}
                  onPress={() => confirmRemove(member)}
                  style={({ pressed }) => ({
                    opacity: pressed || pendingId === member.id ? 0.6 : 1,
                    paddingHorizontal: 8,
                    paddingVertical: 6,
                  })}
                >
                  <AppText tone={canRemove ? "owe" : "muted"} variant="small">
                    Remove
                  </AppText>
                </Pressable>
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

      <View
        style={{
          borderTopColor: colors.border,
          borderTopWidth: 1,
          gap: 8,
          paddingTop: 12,
        }}
      >
        <AppText variant="small">Leave this group</AppText>
        <AppText tone="muted" variant="caption">
          Your expenses stay with the group. Only possible when you are settled
          up.
        </AppText>
        <Button
          disabled={!me || !canLeave || pendingId === meId}
          label="Leave group"
          onPress={confirmLeave}
          variant="secondary"
        />
      </View>
    </SettingsSection>
  )
}

export function GroupSettingsMembersSkeleton() {
  const { colors } = useTheme()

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

      <View
        style={{
          borderTopColor: colors.border,
          borderTopWidth: 1,
          gap: 8,
          paddingTop: 12,
        }}
      >
        <SkeletonText variant="small" width={110} />
        <SkeletonText variant="caption" width="75%" />
        <ButtonSkeleton width={120} />
      </View>
    </SettingsSectionSkeleton>
  )
}
