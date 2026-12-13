import {
  type ExpenseEditorAction,
  type ExpenseEditorState,
  editorTotalMinor,
  paidMinor,
  payerRemainingMinor,
} from "@chipin/core/expense-editor"
import type { EditorPerson } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import type { Dispatch } from "react"
import { Pressable, StyleSheet, TextInput, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"
import type { EditorReceipt } from "./receipt-field"
import { Segmented } from "./segmented"

export function PaidByPanel({
  currency,
  directory,
  dispatch,
  error,
  meId,
  state,
}: {
  currency: string
  directory: Record<string, EditorPerson>
  dispatch: Dispatch<ExpenseEditorAction<EditorReceipt>>
  error?: string | null
  meId: string
  state: ExpenseEditorState<EditorReceipt>
}) {
  const { colors, fonts } = useTheme()
  const total = editorTotalMinor(state)
  const remaining = payerRemainingMinor(state)

  const nameOf = (personId: string) =>
    personId === meId ? "You" : (directory[personId]?.name ?? "Unknown")

  return (
    <View
      style={{
        backgroundColor: colors.cardAlt,
        borderRadius: radii.card,
        gap: 10,
        padding: 12,
      }}
    >
      <Segmented
        onChange={(value) =>
          dispatch({
            type: "setMultiplePayers",
            multiple: value === "multiple",
          })
        }
        options={[
          { label: "One person", value: "one" },
          { label: "Multiple people", value: "multiple" },
        ]}
        value={state.multiplePayers ? "multiple" : "one"}
      />

      {state.multiplePayers ? (
        <View style={{ gap: 8 }}>
          {state.peopleIds.map((personId) => {
            const person = directory[personId]
            const payer = state.payers.find(
              (candidate) => candidate.personId === personId
            )
            return (
              <View
                key={personId}
                style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
              >
                <Avatar
                  id={personId}
                  isPlaceholder={person?.isPlaceholder}
                  name={person?.name ?? "?"}
                  size={30}
                />
                <AppText numberOfLines={1} style={{ flex: 1 }} variant="small">
                  {nameOf(personId)}
                </AppText>
                <TextInput
                  accessibilityLabel={`${nameOf(personId)} paid`}
                  inputMode="decimal"
                  onChangeText={(value) =>
                    dispatch({
                      type: "setPayerAmount",
                      personId,
                      amount: value,
                    })
                  }
                  placeholder="0.00"
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.accent}
                  style={[
                    styles.amount,
                    {
                      backgroundColor: colors.card,
                      borderColor: error ? colors.owe : colors.border,
                      color: colors.ink,
                      fontFamily: fonts.mono,
                    },
                  ]}
                  value={payer?.amount ?? ""}
                />
              </View>
            )
          })}
          <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
            {remaining > 0 ? (
              <AppText tone="owe" variant="caption">
                <Money
                  amountMinor={remaining}
                  currency={currency}
                  tone="owe"
                  variant="caption"
                />{" "}
                left
              </AppText>
            ) : remaining < 0 ? (
              <AppText tone="owe" variant="caption">
                <Money
                  amountMinor={-remaining}
                  currency={currency}
                  tone="owe"
                  variant="caption"
                />{" "}
                over
              </AppText>
            ) : (
              <AppText tone="owed" variant="caption">
                All assigned
              </AppText>
            )}
            {total !== null ? (
              <AppText tone="muted" variant="caption">
                {"\u00b7 paid "}
                <Money
                  amountMinor={paidMinor(state)}
                  currency={currency}
                  variant="caption"
                />
              </AppText>
            ) : null}
          </View>
          {error ? (
            <View
              style={{ alignItems: "center", flexDirection: "row", gap: 6 }}
            >
              <Ionicons color={colors.owe} name="alert-circle" size={14} />
              <AppText tone="owe" variant="caption">
                {error}
              </AppText>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ gap: 2 }}>
          {state.peopleIds.map((personId) => {
            const person = directory[personId]
            const selected = state.payers[0]?.personId === personId
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                key={personId}
                onPress={() => dispatch({ type: "setPayer", personId })}
                style={({ pressed }) => ({
                  alignItems: "center",
                  backgroundColor: selected ? colors.card : "transparent",
                  borderRadius: radii.control,
                  flexDirection: "row",
                  gap: 10,
                  minHeight: 44,
                  opacity: pressed ? 0.6 : 1,
                  paddingHorizontal: 8,
                })}
              >
                <Avatar
                  id={personId}
                  isPlaceholder={person?.isPlaceholder}
                  name={person?.name ?? "?"}
                  size={30}
                />
                <AppText numberOfLines={1} style={{ flex: 1 }} variant="small">
                  {nameOf(personId)}
                </AppText>
                {selected ? (
                  <Ionicons color={colors.accent} name="checkmark" size={18} />
                ) : null}
              </Pressable>
            )
          })}
          {state.peopleIds.length === 0 ? (
            <AppText tone="muted" variant="caption">
              Add someone first.
            </AppText>
          ) : null}
          {error ? (
            <View
              style={{ alignItems: "center", flexDirection: "row", gap: 6 }}
            >
              <Ionicons color={colors.owe} name="alert-circle" size={14} />
              <AppText tone="owe" variant="caption">
                {error}
              </AppText>
            </View>
          ) : null}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  amount: {
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 15,
    minHeight: 40,
    paddingHorizontal: 10,
    paddingVertical: 8,
    textAlign: "right",
    width: 96,
  },
})
