import { Ionicons } from "@expo/vector-icons"
import type { Dispatch } from "react"
import { Pressable, StyleSheet, TextInput, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import {
  type ExpenseEditorAction,
  type ExpenseEditorState,
  editorTotalMinor,
  itemTotalMinor,
  remainingToAssign,
  SPLIT_METHOD_CONTROL_LABELS,
  SPLIT_METHODS,
  splitValuePlaceholder,
} from "@/lib/expense-editor-state"
import { displayName } from "@/lib/person"
import { pluralize } from "@/lib/plural"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { Segmented } from "./segmented"
import type { EditorPerson } from "./use-editor-data"

const methodOptions = SPLIT_METHODS.map((method) => ({
  label: SPLIT_METHOD_CONTROL_LABELS[method],
  value: method,
}))

export function SplitPanel({
  currency,
  defaultSplitGroup,
  directory,
  dispatch,
  draftMode,
  error,
  meId,
  onDraftModeChange,
  pending,
  preview,
  state,
}: {
  currency: string
  defaultSplitGroup?: { id: string; name: string } | null
  directory: Record<string, EditorPerson>
  dispatch: Dispatch<ExpenseEditorAction>
  draftMode?: boolean
  error?: string | null
  meId: string
  onDraftModeChange?: (enabled: boolean) => void
  pending: boolean
  preview: Record<string, number> | null
  state: ExpenseEditorState
}) {
  const { colors, fonts } = useTheme()
  const total = editorTotalMinor(state)
  const included = state.participants.filter(
    (participant) => participant.included
  )
  const settingsGroup =
    state.splitMethod === "shares" && defaultSplitGroup
      ? defaultSplitGroup
      : null

  return (
    <View
      style={{
        backgroundColor: colors.cardAlt,
        borderRadius: radii.card,
        gap: 12,
        padding: 12,
      }}
    >
      <Segmented
        columns={3}
        onChange={(method) => dispatch({ type: "setSplitMethod", method })}
        options={methodOptions}
        value={state.splitMethod}
      />

      {error ? (
        <AppText
          style={{
            backgroundColor: colors.oweSoft,
            borderRadius: 8,
            paddingHorizontal: 8,
            paddingVertical: 6,
          }}
          tone="owe"
          variant="caption"
        >
          {error}
        </AppText>
      ) : null}

      {settingsGroup ? (
        <AppText tone="muted" variant="caption">
          Default split from {settingsGroup.name} settings.
        </AppText>
      ) : null}

      <View style={{ gap: 2 }}>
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
                  opacity: pressed ? 0.5 : 1,
                  padding: 4,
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
                  style={{ alignItems: "center", flexDirection: "row", gap: 4 }}
                >
                  <TextInput
                    accessibilityLabel={`${displayName(person, meId, "Person")} split value`}
                    inputMode="decimal"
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
                        borderColor: colors.border,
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
                {!isIncluded ? (
                  <AppText tone="muted" variant="caption">
                    excluded
                  </AppText>
                ) : pending ? (
                  <AppText tone="muted" variant="caption">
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
                    variant="money"
                  />
                )}
              </View>
            </View>
          )
        })}
      </View>

      {state.splitMethod === "itemized" ? (
        <View style={{ gap: 10 }}>
          {onDraftModeChange ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: Boolean(draftMode) }}
              onPress={() => onDraftModeChange(!draftMode)}
              style={styles.draftToggle}
            >
              <Ionicons
                color={colors.accent}
                name={draftMode ? "checkbox-outline" : "square-outline"}
                size={20}
              />
              <AppText>Let people claim items</AppText>
            </Pressable>
          ) : null}
          {state.items.map((item) => (
            <View
              key={item.key}
              style={{
                backgroundColor: colors.card,
                borderRadius: radii.control,
                gap: 8,
                padding: 8,
              }}
            >
              <View
                style={{ alignItems: "center", flexDirection: "row", gap: 8 }}
              >
                <TextInput
                  accessibilityLabel="Item name"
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
                      borderColor: colors.border,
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
                      borderColor: colors.border,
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
                    opacity: pressed ? 0.5 : 1,
                    padding: 6,
                  })}
                >
                  <Ionicons color={colors.muted} name="close" size={18} />
                </Pressable>
              </View>
              {draftMode ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: Boolean(item.shared) }}
                  onPress={() =>
                    dispatch({
                      type: "setItem",
                      key: item.key,
                      patch: { shared: !item.shared },
                    })
                  }
                  style={styles.draftToggle}
                >
                  <Ionicons
                    color={colors.accent}
                    name={item.shared ? "checkbox-outline" : "square-outline"}
                    size={20}
                  />
                  <AppText>Split among everyone</AppText>
                </Pressable>
              ) : (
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
                        accessibilityRole="button"
                        accessibilityState={{ selected: assigned }}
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
                          minHeight: 32,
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
                    borderColor: colors.border,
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
          <View style={{ flex: 1 }}>{remainingLabel(state)}</View>
          {total !== null ? (
            <AppText tone="muted" variant="caption">
              Total{" "}
              <Money
                amountMinor={total}
                currency={currency}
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

const remainingLabel = (state: ExpenseEditorState) => {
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
          <AppText tone="owe" variant="caption">
            <Money
              amountMinor={-remaining.remainingMinor}
              currency={state.currency}
              tone="owe"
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
              variant="caption"
            />{" "}
            split equally, adjustments on top
          </AppText>
        )
      }

      return (
        <AppText tone="owe" variant="caption">
          <Money
            amountMinor={remaining.remainingMinor}
            currency={state.currency}
            tone="owe"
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
        <AppText tone="owe" variant="caption">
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
  draftToggle: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    minHeight: 44,
  },
  amount: {
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 15,
    minHeight: 40,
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
    minHeight: 40,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
})
