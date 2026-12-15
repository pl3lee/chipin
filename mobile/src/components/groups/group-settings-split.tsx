import {
  defaultWeightRows,
  formatPercent,
  isEqualSplit,
  type MemberWeight,
  parseWeight,
  weightPreview,
  weightsDiffer,
} from "@chipin/core/default-split"
import type {
  DebtBody,
  GroupBalancesResponseBody,
  GroupBody,
} from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import type { SectionState } from "@chipin/core/section-error"
import {
  simplifyChangeLine,
  simplifyPreview,
  simplifyToggleLabel,
} from "@chipin/core/simplify-debts"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import type { ViewStyle } from "react-native"
import {
  Pressable,
  ScrollView,
  Switch,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { Avatar } from "@/components/avatar"
import { BottomSheetModal } from "@/components/bottom-sheet-modal"
import { Button, ButtonSkeleton } from "@/components/button"
import { Divider } from "@/components/divider"
import { Money } from "@/components/money"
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

function PreviewDebtRow({ debt, meId }: { debt: DebtBody; meId: string }) {
  const iOwe = debt.from.id === meId
  const owesMe = debt.to.id === meId

  return (
    <View
      style={{
        alignItems: "baseline",
        flexDirection: "row",
        gap: 10,
        justifyContent: "space-between",
      }}
    >
      <AppText style={{ flexShrink: 1 }} variant="small">
        {iOwe ? (
          <>You owe {displayName(debt.to, meId)}</>
        ) : owesMe ? (
          <>{displayName(debt.from, meId)} owes you</>
        ) : (
          <>
            {displayName(debt.from, meId)} owes {displayName(debt.to, meId)}
          </>
        )}
      </AppText>
      <View style={{ flexShrink: 0 }}>
        <Money
          amountMinor={debt.amount_minor}
          currency={debt.currency}
          tone={iOwe ? "owe" : owesMe ? "owed" : "muted"}
          variant="small"
        />
      </View>
    </View>
  )
}

export function GroupSettingsSplit({
  alternate,
  balances,
  group,
  meId,
}: {
  alternate: SectionState<GroupBalancesResponseBody>
  balances: SectionState<GroupBalancesResponseBody>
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
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [snapshot, setSnapshot] = useState<{
    debts: readonly DebtBody[]
    targetMode: boolean
  } | null>(null)
  const { height } = useWindowDimensions()
  const previewState = simplifyPreview({
    alternate,
    current: balances,
    savedMode: group.simplify_debts,
  })
  const retryPreview = () => {
    if (balances.state === "failed") {
      balances.retry()
    }
    if (alternate.state === "failed") {
      alternate.retry()
    }
  }

  const rows = defaultWeightRows(members)
  const savedWeights = rows.map((row) => ({
    personId: row.member.id,
    weight: row.weight,
  }))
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

  const toggleSimplified = async (
    checked: boolean,
    fromPreview = false
  ): Promise<boolean> => {
    setSimplifyMessage(null)
    setPreviewError(null)
    try {
      await update.mutateAsync({
        data: { simplify_debts: checked },
        groupId: group.id,
      })
      if (fromPreview) {
        setPreviewOpen(false)
        setSnapshot(null)
      }
      void queryClient.invalidateQueries()
      return true
    } catch (error) {
      if (fromPreview) {
        setPreviewError(describeError(error))
      } else {
        setSimplifyMessage({ text: describeError(error), tone: "owe" })
      }
      return false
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

  useEffect(() => {
    if (
      previewOpen &&
      snapshot &&
      group.simplify_debts === snapshot.targetMode
    ) {
      setPreviewOpen(false)
      setSnapshot(null)
    }
  }, [group.simplify_debts, previewOpen, snapshot])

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
        {previewState.state === "ready" ? (
          <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
            <AppText tone="muted" variant="small">
              {simplifyChangeLine(previewState.count)}
            </AppText>
            {previewState.count > 0 ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  setSnapshot({
                    debts: previewState.debts,
                    targetMode: previewState.targetMode,
                  })
                  setPreviewError(null)
                  setPreviewOpen(true)
                }}
                style={({ pressed }) => ({
                  justifyContent: "center",
                  minHeight: 44,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <AppText tone="accent" variant="small">
                  Preview
                </AppText>
              </Pressable>
            ) : null}
          </View>
        ) : previewState.state === "failed" ? (
          <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
            <AppText tone="muted" variant="small">
              Couldn't load the preview.
            </AppText>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={retryPreview}
              style={({ pressed }) => ({
                justifyContent: "center",
                minHeight: 44,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <AppText tone="accent" variant="small">
                Retry
              </AppText>
            </Pressable>
          </View>
        ) : null}
        {simplifyMessage ? (
          <AppText tone={simplifyMessage.tone} variant="small">
            {simplifyMessage.text}
          </AppText>
        ) : null}
      </SettingsSection>

      <BottomSheetModal
        onClose={() => {
          setPreviewOpen(false)
          setSnapshot(null)
          setPreviewError(null)
        }}
        visible={previewOpen}
      >
        <SafeAreaView
          edges={["bottom", "left", "right"]}
          style={{
            alignSelf: "center",
            backgroundColor: colors.page,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            maxHeight: height * 0.7,
            maxWidth: 560,
            width: "100%",
          }}
        >
          <View style={{ flexShrink: 1, gap: 12, padding: 16 }}>
            <AppText variant="heading">Debts after this change</AppText>
            <ScrollView style={{ flexShrink: 1 }}>
              <View style={{ gap: 12 }}>
                {(snapshot?.debts ?? []).length === 0 ? (
                  <AppText tone="muted" variant="small">
                    Nobody owes anybody.
                  </AppText>
                ) : (
                  (snapshot?.debts ?? []).map((debt) => (
                    <PreviewDebtRow
                      debt={debt}
                      key={debt.from.id + debt.to.id + debt.currency}
                      meId={meId}
                    />
                  ))
                )}
              </View>
            </ScrollView>
            {previewError ? (
              <AppText tone="owe" variant="small">
                {previewError}
              </AppText>
            ) : null}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
              <Button
                label="Cancel"
                onPress={() => {
                  setPreviewOpen(false)
                  setSnapshot(null)
                  setPreviewError(null)
                }}
                style={{ flex: 1 }}
                variant="secondary"
              />
              <Button
                disabled={update.isPending}
                label={
                  update.isPending
                    ? "Saving\u2026"
                    : simplifyToggleLabel(
                        snapshot ? !snapshot.targetMode : group.simplify_debts
                      )
                }
                onPress={() => {
                  if (snapshot) {
                    void toggleSimplified(snapshot.targetMode, true)
                  }
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </SafeAreaView>
      </BottomSheetModal>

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
        {rows.map(({ member, weight }, index) => (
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
                value={draft?.[member.id] ?? String(weight)}
              />
            </View>
          </View>
        ))}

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
