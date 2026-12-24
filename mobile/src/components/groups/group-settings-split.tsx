import {
  defaultWeightRows,
  formatPercent,
  isEqualSplit,
  type MemberWeight,
  parseWeight,
  weightPreview,
  weightsDiffer,
} from "@chipin/core/default-split"
import type { DebtBody, GroupBody } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import type { SimplifyRead } from "@chipin/core/simplify-debts"
import {
  simplifyChangeLine,
  simplifyPreview,
  simplifyToggleLabel,
} from "@chipin/core/simplify-debts"
import { useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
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
import { SectionError } from "@/components/section-error"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText, type TextTone } from "@/components/text"
import { useToast } from "@/components/toast"
import { usePatchV1GroupsByGroupId } from "@/generated/api/client"
import { describeError } from "@/lib/errors"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { Segmented } from "./segmented"
import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"

const WEIGHT_ROW: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 10,
  paddingVertical: 8,
}
const WEIGHT_AVATAR_SIZE = 30
const WEIGHT_INPUT_HEIGHT = 44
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
  current,
  group,
  meId,
}: {
  alternate: SimplifyRead<DebtBody>
  current: SimplifyRead<DebtBody>
  group: GroupBody
  meId: string
}) {
  const { colors } = useTheme()
  const queryClient = useQueryClient()
  const toast = useToast()
  const simplifyUpdate = usePatchV1GroupsByGroupId()
  const weightsUpdate = usePatchV1GroupsByGroupId()
  const anySavePending = simplifyUpdate.isPending || weightsUpdate.isPending
  const members = group.members ?? []
  const rows = defaultWeightRows(members)
  const savedWeights = rows.map((row) => ({
    personId: row.member.id,
    weight: row.weight,
  }))
  const [mode, setMode] = useState<"equal" | "weighted">(() =>
    isEqualSplit(savedWeights) ? "equal" : "weighted"
  )
  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const [weightsMessage, setWeightsMessage] = useState<Message | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [snapshot, setSnapshot] = useState<{
    alternate: SimplifyRead<DebtBody>["balances"]
    current: SimplifyRead<DebtBody>["balances"]
    count: number
    debts: readonly DebtBody[]
    targetMode: boolean
  } | null>(null)
  const savingSimplify = useRef(false)
  const { height } = useWindowDimensions()
  const previewState = simplifyPreview({
    alternate,
    current,
    savedMode: group.simplify_debts,
  })

  const savedModeLabel = group.simplify_debts ? "On" : "Off"
  const previewLoading = current.fetching || alternate.fetching
  const canPreview = previewState.state === "ready" && !previewLoading
  const matchesSnapshot =
    canPreview &&
    snapshot?.targetMode === previewState.targetMode &&
    snapshot.current === current.balances &&
    snapshot.alternate === alternate.balances

  const openPreview = () => {
    if (!canPreview || anySavePending || savingSimplify.current) {
      return
    }
    setSnapshot({
      alternate: alternate.balances,
      count: previewState.count,
      current: current.balances,
      debts: previewState.debts,
      targetMode: previewState.targetMode,
    })
    setPreviewError(null)
    setPreviewOpen(true)
  }

  const closePreview = () => {
    if (!savingSimplify.current) {
      setPreviewOpen(false)
    }
  }

  const weights = savedWeights.map((entry) => ({
    personId: entry.personId,
    weight: parseWeight(
      draft?.[entry.personId] ?? (mode === "equal" ? "1" : String(entry.weight))
    ),
  }))
  const invalid =
    mode === "weighted" && weights.some((entry) => entry.weight === null)
  const parsed: MemberWeight[] = weights.map((entry) => ({
    personId: entry.personId,
    weight: entry.weight ?? 0,
  }))
  const preview = new Map(
    weightPreview(parsed).map((entry) => [entry.personId, entry.percent])
  )
  const isDirty = weightsDiffer(parsed, savedWeights)

  const applySimplify = async () => {
    if (
      !previewOpen ||
      !matchesSnapshot ||
      anySavePending ||
      savingSimplify.current
    ) {
      return
    }
    savingSimplify.current = true
    setPreviewError(null)
    try {
      await simplifyUpdate.mutateAsync({
        data: { simplify_debts: snapshot.targetMode },
        groupId: group.id,
      })
      setPreviewOpen(false)
      await queryClient.invalidateQueries()
      toast.show({
        message: snapshot.targetMode
          ? "Debts are now simplified."
          : "Debts now follow each expense.",
      })
    } catch (error) {
      setPreviewError(describeError(error))
    } finally {
      savingSimplify.current = false
    }
  }

  const chooseMode = (next: "equal" | "weighted") => {
    setMode(next)
    setWeightsMessage(null)
    if (next === "equal") {
      setDraft(Object.fromEntries(rows.map(({ member }) => [member.id, "1"])))
    } else {
      setDraft(null)
    }
  }

  const saveWeights = async () => {
    if (invalid) {
      return
    }

    setWeightsMessage(null)
    const equal = mode === "equal" || isEqualSplit(parsed)
    try {
      await weightsUpdate.mutateAsync({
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
      setMode(equal ? "equal" : "weighted")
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
          <Pressable
            accessibilityLabel={`Simplify debts, ${savedModeLabel}`}
            accessibilityRole="switch"
            testID="simplify-debts-switch"
            accessibilityState={{
              checked: group.simplify_debts,
              disabled: anySavePending || !canPreview,
            }}
            disabled={anySavePending || !canPreview}
            onPress={openPreview}
            style={{
              ...SWITCH_ROW,
              justifyContent: "flex-end",
              minHeight: 44,
              minWidth: 44,
            }}
          >
            <AppText tone="muted" variant="caption">
              {savedModeLabel}
            </AppText>
            <View pointerEvents="none">
              <Switch
                accessible={false}
                disabled={anySavePending}
                importantForAccessibility="no"
                ios_backgroundColor={colors.cardAlt}
                thumbColor={group.simplify_debts ? colors.accent : colors.card}
                trackColor={{
                  false: colors.cardAlt,
                  true: colors.accentSoft,
                }}
                value={group.simplify_debts}
              />
            </View>
          </Pressable>
        }
        description="Fewer payments can settle the group."
        title="Simplify debts"
      >
        {canPreview ? (
          <AppText tone="muted" variant="small">
            {simplifyChangeLine(previewState.count)}
          </AppText>
        ) : previewState.state === "failed" ? (
          <SectionError
            onRetry={previewState.retry}
            retrying={previewState.retrying}
            section="preview"
          />
        ) : (
          <AppText
            accessibilityLiveRegion="polite"
            tone="muted"
            variant="small"
          >
            Loading suggested payments…
          </AppText>
        )}
      </SettingsSection>

      <BottomSheetModal onClose={closePreview} visible={previewOpen}>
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
            <ScrollView
              contentContainerStyle={{ gap: 12 }}
              style={{ flexShrink: 1 }}
            >
              <AppText variant="heading">
                Suggested payments after this change
              </AppText>
              <AppText tone="muted" variant="small">
                Each person’s net balance stays the same.
              </AppText>
              {snapshot ? (
                <AppText tone="muted" variant="small">
                  {simplifyChangeLine(snapshot.count)}
                </AppText>
              ) : null}
              {(snapshot?.debts ?? []).length === 0 ? (
                <AppText tone="muted" variant="small">
                  No payments are suggested.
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
              {previewError ? (
                <AppText tone="owe" variant="small">
                  {previewError}
                </AppText>
              ) : null}
              {previewOpen && !matchesSnapshot ? (
                previewState.state === "failed" ? (
                  <SectionError
                    onRetry={previewState.retry}
                    retrying={previewState.retrying}
                    section="preview"
                  />
                ) : canPreview ? (
                  <Button
                    disabled={anySavePending}
                    label="Review updated payments"
                    onPress={openPreview}
                    variant="secondary"
                  />
                ) : (
                  <AppText
                    accessibilityLiveRegion="polite"
                    tone="muted"
                    variant="small"
                  >
                    Updating suggested payments…
                  </AppText>
                )
              ) : null}
            </ScrollView>
            <View style={{ gap: 10, marginTop: 4 }}>
              <Button
                disabled={simplifyUpdate.isPending}
                label="Cancel"
                onPress={closePreview}
                variant="secondary"
              />
              <Button
                disabled={anySavePending || !matchesSnapshot}
                label={
                  simplifyUpdate.isPending
                    ? "Saving…"
                    : simplifyToggleLabel(!snapshot?.targetMode)
                }
                onPress={() => void applySimplify()}
              />
            </View>
          </View>
        </SafeAreaView>
      </BottomSheetModal>

      <SettingsSection title="Default split">
        <Segmented
          equal
          onChange={chooseMode}
          options={[
            { id: "equal", label: "Equal" },
            { id: "weighted", label: "Weighted" },
          ]}
          value={mode}
        />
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
                onChangeText={(value) => {
                  setMode("weighted")
                  setWeightsMessage(null)
                  setDraft((current) => ({
                    ...(current ??
                      Object.fromEntries(
                        savedWeights.map((saved) => [
                          saved.personId,
                          mode === "equal" ? "1" : String(saved.weight),
                        ])
                      )),
                    [member.id]: value,
                  }))
                }}
                selectionColor={colors.accent}
                style={{
                  backgroundColor: colors.cardAlt,
                  borderColor: colors.fieldBorder,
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
            disabled={invalid || !isDirty || anySavePending}
            label={weightsUpdate.isPending ? "Saving…" : "Save weights"}
            onPress={() => void saveWeights()}
            variant={isDirty ? "primary" : "secondary"}
          />
          {isDirty ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => {
                setDraft(null)
                setWeightsMessage(null)
                setMode(isEqualSplit(savedWeights) ? "equal" : "weighted")
              }}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <AppText tone="muted" variant="small">
                Reset
              </AppText>
            </Pressable>
          ) : null}
        </View>
      </SettingsSection>
    </>
  )
}

export function GroupSettingsSplitSkeleton() {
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

      <SettingsSectionSkeleton>
        <SkeletonBlock height={44} radius={radii.pill} width="100%" />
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
