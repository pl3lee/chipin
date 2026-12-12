import {
  formatPercent,
  isEqualSplit,
  type MemberWeight,
  parseWeight,
  weightPreview,
  weightsDiffer,
  weightsFromMembers,
} from "@chipin/core/default-split"
import type { GroupBody } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, Switch, TextInput, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Button, ButtonSkeleton } from "@/components/button"
import { Divider } from "@/components/divider"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import { usePatchV1GroupsByGroupId } from "@/generated/api/client"
import { describeError } from "@/lib/errors"
import type { ThemeColors } from "@/theme/tokens"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"

const WEIGHT_ROW: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 10,
  paddingVertical: 8,
}
const WEIGHT_AVATAR_SIZE = 30
const WEIGHT_INPUT_HEIGHT = 40
const WEIGHT_INPUT_WIDTH = 56
const WEIGHT_ROWS = 2
const SWITCH_WIDTH = 51
const SWITCH_HEIGHT = 31
const SWITCH_ROW: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 8,
}
const SWITCH_CAPTION_WIDTH = 18
const EQUAL_LABEL_WIDTH = 34

const equalFrame = (colors: ThemeColors): ViewStyle => ({
  borderColor: colors.border,
  borderRadius: radii.control,
  borderWidth: 1,
  paddingHorizontal: 12,
  paddingVertical: 6,
})

type Message = { text: string; tone: TextTone }

export function GroupSettingsSplit({
  group,
  meId,
}: {
  group: GroupBody
  meId: string
}) {
  const { colors } = useTheme()
  const queryClient = useQueryClient()
  const update = usePatchV1GroupsByGroupId()
  const members = group.members ?? []
  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const [simplifyMessage, setSimplifyMessage] = useState<Message | null>(null)
  const [weightsMessage, setWeightsMessage] = useState<Message | null>(null)

  const savedWeights = weightsFromMembers(members)
  const memberById = new Map(
    members
      .filter((member) => !member.is_deleted)
      .map((member) => [member.id, member])
  )
  const weights = savedWeights.map((entry) => ({
    personId: entry.personId,
    weight: parseWeight(draft?.[entry.personId] ?? String(entry.weight)),
  }))
  const invalid = weights.some((entry) => entry.weight === null)
  const parsed: MemberWeight[] = weights.map((entry) => ({
    personId: entry.personId,
    weight: entry.weight ?? 0,
  }))
  const preview = new Map(
    weightPreview(parsed).map((entry) => [entry.personId, entry.percent])
  )
  const isDirty = weightsDiffer(parsed, savedWeights)

  const toggleSimplified = async (checked: boolean) => {
    setSimplifyMessage(null)
    try {
      await update.mutateAsync({
        data: { simplify_debts: checked },
        groupId: group.id,
      })
      void queryClient.invalidateQueries()
    } catch (error) {
      setSimplifyMessage({ text: describeError(error), tone: "owe" })
    }
  }

  const saveWeights = async () => {
    if (invalid) {
      return
    }

    setWeightsMessage(null)
    const equal = isEqualSplit(parsed)
    try {
      await update.mutateAsync({
        data: {
          default_weights: equal
            ? []
            : parsed.map((entry) => ({
                person_id: entry.personId,
                weight: entry.weight,
              })),
        },
        groupId: group.id,
      })
      void queryClient.invalidateQueries()
      setDraft(null)
      setWeightsMessage({
        text: equal
          ? "Default split is equal."
          : "Default split weights saved.",
        tone: "muted",
      })
    } catch (error) {
      setWeightsMessage({ text: describeError(error), tone: "owe" })
    }
  }

  return (
    <>
      <SettingsSection
        action={
          <View style={SWITCH_ROW}>
            <AppText tone="muted" variant="caption">
              {group.simplify_debts ? "On" : "Off"}
            </AppText>
            <Switch
              accessibilityLabel="Simplify debts"
              disabled={update.isPending}
              ios_backgroundColor={colors.cardAlt}
              onValueChange={(checked) => void toggleSimplified(checked)}
              thumbColor={group.simplify_debts ? colors.accent : colors.card}
              trackColor={{ false: colors.cardAlt, true: colors.accentSoft }}
              value={group.simplify_debts}
            />
          </View>
        }
        description="Fewer transfers settle the whole group."
        title="Simplify debts"
      >
        <AppText tone="muted" variant="caption">
          {group.simplify_debts
            ? "ChipIn nets everyone's balances across the group, so the debts list shows the fewest payments that settle everyone."
            : "Each expense creates a debt back to whoever paid it, so you may see more, smaller transfers."}
        </AppText>
        {simplifyMessage ? (
          <AppText tone={simplifyMessage.tone} variant="small">
            {simplifyMessage.text}
          </AppText>
        ) : null}
      </SettingsSection>

      <SettingsSection
        action={
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              setDraft(
                Object.fromEntries(
                  savedWeights.map((entry) => [entry.personId, "1"])
                )
              )
              setWeightsMessage(null)
            }}
            style={({ pressed }) => ({
              ...equalFrame(colors),
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <AppText tone="accent" variant="small">
              Equal
            </AppText>
          </Pressable>
        }
        description="New expenses in this group start with these shares. Everyone at 1 is an equal split."
        title="Default split"
      >
        {savedWeights.map((entry, index) => {
          const member = memberById.get(entry.personId)
          if (!member) {
            return null
          }
          return (
            <View key={member.id}>
              {index > 0 ? <Divider /> : null}
              <View style={WEIGHT_ROW}>
                <Avatar
                  id={member.id}
                  isPlaceholder={member.is_placeholder}
                  name={member.name}
                  size={WEIGHT_AVATAR_SIZE}
                />
                <AppText numberOfLines={1} style={{ flex: 1 }} variant="small">
                  {displayName(member, meId)}
                </AppText>
                <AppText tone="muted" variant="caption">
                  {formatPercent(preview.get(member.id) ?? 0)}
                </AppText>
                <TextInput
                  accessibilityLabel={`Default weight for ${displayName(member, meId)}`}
                  keyboardType="number-pad"
                  maxLength={3}
                  onChangeText={(value) =>
                    setDraft((current) => ({
                      ...(current ??
                        Object.fromEntries(
                          savedWeights.map((saved) => [
                            saved.personId,
                            String(saved.weight),
                          ])
                        )),
                      [member.id]: value,
                    }))
                  }
                  selectionColor={colors.accent}
                  style={{
                    backgroundColor: colors.cardAlt,
                    borderColor: colors.border,
                    borderRadius: radii.control,
                    borderWidth: 1,
                    color: colors.ink,
                    fontFamily: "GeistMono_400Regular",
                    fontSize: 14,
                    height: WEIGHT_INPUT_HEIGHT,
                    paddingHorizontal: 8,
                    textAlign: "right",
                    width: WEIGHT_INPUT_WIDTH,
                  }}
                  value={draft?.[member.id] ?? String(entry.weight)}
                />
              </View>
            </View>
          )
        })}

        {invalid ? (
          <AppText tone="owe" variant="small">
            Weights are positive whole numbers.
          </AppText>
        ) : null}

        {weightsMessage ? (
          <AppText tone={weightsMessage.tone} variant="small">
            {weightsMessage.text}
          </AppText>
        ) : null}

        <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
          <Button
            disabled={invalid || !isDirty || update.isPending}
            label={update.isPending ? "Saving…" : "Save weights"}
            onPress={() => void saveWeights()}
            variant="secondary"
          />
          {isDirty ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => {
                setDraft(null)
                setWeightsMessage(null)
              }}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <AppText tone="muted" variant="small">
                Reset
              </AppText>
            </Pressable>
          ) : (
            <AppText tone="muted" variant="caption">
              {isEqualSplit(savedWeights)
                ? "Equal split"
                : "Weighted split saved"}
            </AppText>
          )}
        </View>
      </SettingsSection>
    </>
  )
}

export function GroupSettingsSplitSkeleton() {
  const { colors } = useTheme()

  return (
    <>
      <SettingsSectionSkeleton
        action={
          <View style={SWITCH_ROW}>
            <SkeletonText variant="caption" width={SWITCH_CAPTION_WIDTH} />
            <SkeletonBlock
              height={SWITCH_HEIGHT}
              radius={radii.pill}
              width={SWITCH_WIDTH}
            />
          </View>
        }
      >
        <SkeletonText variant="caption" width="90%" />
        <SkeletonText variant="caption" width="70%" />
      </SettingsSectionSkeleton>

      <SettingsSectionSkeleton
        action={
          <View style={equalFrame(colors)}>
            <SkeletonText variant="small" width={EQUAL_LABEL_WIDTH} />
          </View>
        }
      >
        {Array.from({ length: WEIGHT_ROWS }, (_, line) => line).map((line) => (
          <View key={`weight-skeleton-${line}`}>
            {line > 0 ? <Divider /> : null}
            <View style={WEIGHT_ROW}>
              <SkeletonCircle size={WEIGHT_AVATAR_SIZE} />
              <View style={{ flex: 1 }}>
                <SkeletonText variant="small" width="45%" />
              </View>
              <SkeletonText variant="caption" width={34} />
              <SkeletonBlock
                height={WEIGHT_INPUT_HEIGHT}
                radius={radii.control}
                width={WEIGHT_INPUT_WIDTH}
              />
            </View>
          </View>
        ))}

        <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
          <ButtonSkeleton width={118} />
          <SkeletonText variant="caption" width={80} />
        </View>
      </SettingsSectionSkeleton>
    </>
  )
}
