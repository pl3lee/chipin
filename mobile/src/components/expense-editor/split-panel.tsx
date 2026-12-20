import {
  canCollectItemClaims,
  type ExpenseEditorAction,
  type ExpenseEditorState,
  editorTotalMinor,
  hasUnclaimedLines,
  itemTotalMinor,
  remainingToAssign,
  SPLIT_METHOD_CONTROL_LABELS,
  SPLIT_METHODS,
  splitValuePlaceholder,
} from "@chipin/core/expense-editor"
import type { EditorPerson } from "@chipin/core/person"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import type { Dispatch } from "react"
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native"
import { Avatar } from "@/components/avatar"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import { pluralize } from "@/lib/plural"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"
import type { EditorReceipt } from "./receipt-field"
import { Segmented } from "./segmented"

const methodOptions = SPLIT_METHODS.map((method) => ({
  label: SPLIT_METHOD_CONTROL_LABELS[method],
  value: method,
}))

export function SplitPanel({
  currency,
  defaultSplitGroup,
  directory,
  dispatch,
  error,
  fieldFocus,
  rememberFields,
  showAllocation,
  meId,
  pending,
  preview,
  previewError,
  onErrorLayout,
  state,
}: {
  currency: string
  defaultSplitGroup?: { id: string; name: string } | null
  directory: Record<string, EditorPerson>
  dispatch: Dispatch<ExpenseEditorAction<EditorReceipt>>
  error?: string | null
  fieldFocus: (key: string) => {
    onBlur: () => void
    onFocus: () => void
    onLayout: (event: LayoutChangeEvent) => void
  }
  rememberFields: (event: LayoutChangeEvent) => void
  showAllocation: boolean
  meId: string
  pending: boolean
  preview: Record<string, number> | null
  previewError?: string | null
  onErrorLayout?: (event: LayoutChangeEvent) => void
  state: ExpenseEditorState<EditorReceipt>
}) {
  const { colors, fonts } = useTheme()
  const total = editorTotalMinor(state)
  const claimsAfterSave = canCollectItemClaims(state)
  const included = state.participants.filter(
    (participant) => participant.included
  )
  const settingsGroup =
    state.splitMethod === "shares" && defaultSplitGroup
      ? defaultSplitGroup
      : null
  const unclaimedLines = hasUnclaimedLines(state)

  return (
    <View style={{ gap: 12 }}>
      <Segmented
        columns={3}
        onChange={(method) => dispatch({ type: "setSplitMethod", method })}
        options={methodOptions}
        value={state.splitMethod}
      />

      {settingsGroup ? (
        <AppText tone="muted" variant="caption">
          Default split from {settingsGroup.name} settings.
        </AppText>
      ) : null}

      <AppText accessibilityLiveRegion="polite" tone="muted" variant="caption">
        {pending ? "Shares updating…" : "Share preview"}
      </AppText>

      {state.splitMethod === "adjustment" ? (
        <AppText tone="muted" variant="caption">
          Split the amount left after adjustments equally, then add each
          person’s adjustment to their share.
        </AppText>
      ) : null}

      {claimsAfterSave ? null : (
        <View onLayout={rememberFields} style={{ gap: 2 }}>
          {state.peopleIds.map((personId) => {
            const person = directory[personId]
            const participant = state.participants.find(
              (candidate) => candidate.personId === personId
            )
            const isIncluded = participant?.included ?? false
            const share = preview?.[personId]
            const showsValue =
              isIncluded &&
              state.splitMethod !== "equal" &&
              state.splitMethod !== "itemized"

            return (
              <View
                collapsable={false}
                key={personId}
                onLayout={fieldFocus(personId).onLayout}
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 8,
                  minHeight: 48,
                  opacity: isIncluded ? 1 : 0.55,
                }}
                testID="split-row"
              >
                <Pressable
                  accessibilityLabel={`Split with ${displayName(person, meId, "person")}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isIncluded }}
                  hitSlop={6}
                  onPress={() =>
                    dispatch({ type: "toggleParticipant", personId })
                  }
                  style={({ pressed }) => ({
                    alignItems: "center",
                    height: 44,
                    justifyContent: "center",
                    opacity: pressed ? 0.5 : 1,
                    width: 44,
                  })}
                >
                  <Ionicons
                    color={isIncluded ? colors.accent : colors.muted}
                    name={isIncluded ? "checkbox" : "square-outline"}
                    size={22}
                  />
                </Pressable>
                <Avatar
                  id={personId}
                  isPlaceholder={person?.isPlaceholder}
                  name={person?.name ?? "?"}
                  size={30}
                />
                <AppText numberOfLines={1} style={{ flex: 1 }} variant="small">
                  {displayName(person, meId, "Unknown")}
                </AppText>
                {showsValue ? (
                  <View
                    style={{
                      alignItems: "center",
                      flexDirection: "row",
                      gap: 4,
                    }}
                  >
                    <TextInput
                      accessibilityLabel={`${displayName(person, meId, "Person")} split value`}
                      accessibilityHint={
                        state.splitMethod === "adjustment"
                          ? "Amount added to or subtracted from the equal base"
                          : undefined
                      }
                      inputMode="decimal"
                      onBlur={fieldFocus(personId).onBlur}
                      onFocus={fieldFocus(personId).onFocus}
                      onChangeText={(value) =>
                        dispatch({
                          type: "setParticipantValue",
                          personId,
                          value,
                        })
                      }
                      placeholder={splitValuePlaceholder(state.splitMethod)}
                      placeholderTextColor={colors.muted}
                      selectionColor={colors.accent}
                      style={[
                        styles.amount,
                        {
                          backgroundColor: colors.card,
                          borderColor: error ? colors.owe : colors.fieldBorder,
                          color: colors.ink,
                          fontFamily: fonts.mono,
                        },
                      ]}
                      value={participant?.value ?? ""}
                    />
                    {state.splitMethod === "percent" ? (
                      <AppText tone="muted" variant="caption">
                        %
                      </AppText>
                    ) : null}
                  </View>
                ) : null}
                <View style={{ alignItems: "flex-end", minWidth: 68 }}>
                  {state.splitMethod === "adjustment" && isIncluded ? (
                    <AppText tone="muted" variant="caption">
                      Final share
                    </AppText>
                  ) : null}
                  {!isIncluded ? (
                    <AppText tone="muted" variant="caption">
                      excluded
                    </AppText>
                  ) : pending ? (
                    <AppText
                      accessibilityLabel="Share updating"
                      tone="muted"
                      variant="money"
                    >
                      {"\u2026"}
                    </AppText>
                  ) : share === undefined ? (
                    <AppText tone="muted" variant="mono">
                      {"\u2014"}
                    </AppText>
                  ) : (
                    <Money
                      amountMinor={share}
                      currency={currency}
                      tone="ink"
                      variant="money"
                    />
                  )}
                </View>
              </View>
            )
          })}
        </View>
      )}

      {state.splitMethod === "itemized" ? (
        <View style={{ gap: 10 }}>
          {state.items.map((item) => (
            <View
              key={item.key}
              style={{
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: radii.control,
                borderWidth: 1,
                gap: 8,
                padding: 8,
              }}
            >
              <View
                style={{ alignItems: "center", flexDirection: "row", gap: 8 }}
              >
                <TextInput
                  accessibilityLabel={`${item.name.trim() || "Item"} name`}
                  onChangeText={(value) =>
                    dispatch({
                      type: "setItem",
                      key: item.key,
                      patch: { name: value },
                    })
                  }
                  placeholder="Item"
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.accent}
                  style={[
                    styles.itemName,
                    {
                      borderColor: error ? colors.owe : colors.fieldBorder,
                      color: colors.ink,
                      fontFamily: fonts.body,
                    },
                  ]}
                  value={item.name}
                />
                <TextInput
                  accessibilityLabel={`${item.name || "Item"} amount`}
                  inputMode="decimal"
                  onChangeText={(value) =>
                    dispatch({
                      type: "setItem",
                      key: item.key,
                      patch: { amount: value },
                    })
                  }
                  placeholder="0.00"
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.accent}
                  style={[
                    styles.amount,
                    {
                      borderColor: error ? colors.owe : colors.fieldBorder,
                      color: colors.ink,
                      fontFamily: fonts.mono,
                    },
                  ]}
                  value={item.amount}
                />
                <Pressable
                  accessibilityLabel={`Remove ${item.name || "item"}`}
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() =>
                    dispatch({ type: "removeItem", key: item.key })
                  }
                  style={({ pressed }) => ({
                    alignItems: "center",
                    height: 44,
                    justifyContent: "center",
                    opacity: pressed ? 0.5 : 1,
                    width: 44,
                  })}
                >
                  <Ionicons color={colors.muted} name="close" size={18} />
                </Pressable>
              </View>
              {claimsAfterSave ? null : (
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                >
                  {state.participants.map((participant) => {
                    const person = directory[participant.personId]
                    const assigned = item.personIds.includes(
                      participant.personId
                    )
                    return (
                      <Pressable
                        accessibilityLabel={`${item.name.trim() || "Item"} for ${displayName(person, meId, "Unknown")}`}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: assigned }}
                        key={participant.personId}
                        onPress={() =>
                          dispatch({
                            type: "toggleItemPerson",
                            key: item.key,
                            personId: participant.personId,
                          })
                        }
                        style={({ pressed }) => ({
                          alignItems: "center",
                          backgroundColor: assigned
                            ? colors.accentSoft
                            : "transparent",
                          borderColor: assigned ? colors.accent : colors.border,
                          borderRadius: 999,
                          borderWidth: 1,
                          flexDirection: "row",
                          gap: 6,
                          minHeight: 44,
                          opacity: pressed ? 0.6 : 1,
                          paddingLeft: 4,
                          paddingRight: 10,
                        })}
                      >
                        <Avatar
                          id={participant.personId}
                          isPlaceholder={person?.isPlaceholder}
                          name={person?.name ?? "?"}
                          size={24}
                        />
                        <AppText variant="caption">
                          {displayName(person, meId, "Unknown")}
                        </AppText>
                      </Pressable>
                    )
                  })}
                </View>
              )}
            </View>
          ))}

          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: 10,
              justifyContent: "space-between",
            }}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => dispatch({ type: "addItem" })}
              style={({ pressed }) => ({
                alignItems: "center",
                borderColor: colors.border,
                borderRadius: radii.control,
                borderWidth: 1,
                flexDirection: "row",
                gap: 6,
                minHeight: 44,
                opacity: pressed ? 0.6 : 1,
                paddingHorizontal: 14,
              })}
            >
              <Ionicons color={colors.accent} name="add" size={18} />
              <AppText tone="accent" variant="small">
                Add item
              </AppText>
            </Pressable>
            <View
              style={{ alignItems: "center", flexDirection: "row", gap: 8 }}
            >
              <AppText tone="muted" variant="caption">
                Tax, tip &amp; fees
              </AppText>
              <TextInput
                accessibilityLabel="Tax, tip and fees"
                inputMode="decimal"
                onChangeText={(value) => dispatch({ type: "setExtras", value })}
                placeholder="0.00"
                placeholderTextColor={colors.muted}
                selectionColor={colors.accent}
                style={[
                  styles.amount,
                  {
                    backgroundColor: colors.card,
                    borderColor: error ? colors.owe : colors.fieldBorder,
                    color: colors.ink,
                    fontFamily: fonts.mono,
                  },
                ]}
                value={state.extras}
              />
            </View>
          </View>
          <AppText tone="muted" variant="caption">
            Extras spread proportionally over the items.
          </AppText>
          {state.groupId !== null && unclaimedLines ? (
            <AppText tone="muted" variant="caption">
              Unclaimed lines count toward the payer until someone claims them.
            </AppText>
          ) : null}
        </View>
      ) : null}

      {error ? (
        <View
          onLayout={onErrorLayout}
          style={{ alignItems: "center", flexDirection: "row", gap: 6 }}
        >
          <Ionicons color={colors.owe} name="alert-circle" size={14} />
          <AppText tone="owe" variant="caption">
            {error}
          </AppText>
        </View>
      ) : null}

      <View
        style={{
          borderTopColor: colors.border,
          borderTopWidth: 1,
          gap: 8,
          paddingTop: 8,
        }}
      >
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 8,
            justifyContent: "space-between",
          }}
        >
          <View style={{ flex: 1 }}>
            {error ? null : previewError ? (
              <AppText tone="muted" variant="caption">
                {previewError}
              </AppText>
            ) : showAllocation ? (
              remainingLabel(state)
            ) : null}
          </View>
          {total !== null ? (
            <AppText tone="muted" variant="caption">
              Total{" "}
              <Money
                amountMinor={total}
                currency={currency}
                tone="ink"
                variant="caption"
              />
            </AppText>
          ) : null}
        </View>
        {included.length === 0 ? (
          <AppText tone="owe" variant="caption">
            Pick at least one person to split with.
          </AppText>
        ) : null}
      </View>
    </View>
  )
}

const remainingLabel = (state: ExpenseEditorState<EditorReceipt>) => {
  const remaining = remainingToAssign(state)

  switch (remaining.kind) {
    case "settled": {
      if (state.splitMethod === "itemized") {
        return (
          <AppText tone="muted" variant="caption">
            {itemTotalMinor(state) > 0
              ? "Extras spread over the items"
              : "Add items to set the total"}
          </AppText>
        )
      }

      const included = state.participants.filter(
        (participant) => participant.included
      ).length
      return (
        <AppText tone="muted" variant="caption">
          Split equally between {pluralize(included, "person", "people")}
        </AppText>
      )
    }
    case "minor": {
      if (remaining.remainingMinor === 0) {
        return (
          <AppText tone="owed" variant="caption">
            All assigned
          </AppText>
        )
      }
      if (remaining.remainingMinor < 0) {
        return (
          <AppText tone="muted" variant="caption">
            <Money
              amountMinor={-remaining.remainingMinor}
              currency={state.currency}
              tone="muted"
              variant="caption"
            />{" "}
            over
          </AppText>
        )
      }
      if (state.splitMethod === "adjustment") {
        return (
          <AppText tone="muted" variant="caption">
            Base{" "}
            <Money
              amountMinor={remaining.remainingMinor}
              currency={state.currency}
              tone="ink"
              variant="caption"
            />{" "}
            split equally, adjustments on top
          </AppText>
        )
      }

      return (
        <AppText tone="muted" variant="caption">
          <Money
            amountMinor={remaining.remainingMinor}
            currency={state.currency}
            tone="muted"
            variant="caption"
          />{" "}
          left to assign
        </AppText>
      )
    }
    case "percent": {
      if (Math.abs(remaining.remainingPercent) < 0.00005) {
        return (
          <AppText tone="owed" variant="caption">
            All assigned
          </AppText>
        )
      }
      return (
        <AppText tone="muted" variant="caption">
          {Math.abs(remaining.remainingPercent).toLocaleString("en-US", {
            maximumFractionDigits: 4,
          })}
          % {remaining.remainingPercent > 0 ? "left to assign" : "over"}
        </AppText>
      )
    }
    case "shares":
      return (
        <AppText tone="muted" variant="caption">
          Total weight{" "}
          {remaining.totalShares.toLocaleString("en-US", {
            maximumFractionDigits: 4,
          })}
        </AppText>
      )
  }
}

const styles = StyleSheet.create({
  amount: {
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 15,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 8,
    textAlign: "right",
    width: 84,
  },
  itemName: {
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    fontSize: 15,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
})
