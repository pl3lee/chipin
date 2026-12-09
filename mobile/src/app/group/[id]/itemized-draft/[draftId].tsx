import { Ionicons } from "@expo/vector-icons"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { Chip } from "@/components/chip"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Money } from "@/components/money"
import { contentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import {
  deleteV1GroupsByGroupIdItemizedDraftsByDraftId,
  deleteV1GroupsByGroupIdItemizedDraftsByDraftIdItemsByItemIdClaim,
  postV1GroupsByGroupIdItemizedDraftsByDraftIdConfirm,
  postV1GroupsByGroupIdItemizedDraftsByDraftIdFinish,
  putV1GroupsByGroupIdItemizedDraftsByDraftId,
  putV1GroupsByGroupIdItemizedDraftsByDraftIdItemsByItemIdClaim,
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdItemizedDraftsByDraftId,
  useGetV1Me,
} from "@/generated/api/client"
import type {
  DraftBody,
  GroupMemberBody,
  UpdateDraftRequestBody,
} from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { parseMinor } from "@/lib/expense-editor-state"
import { fromMinor } from "@/lib/money"
import { pluralize } from "@/lib/plural"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

export default function ItemizedDraftScreen() {
  const router = useRouter()
  const { id, draftId } = useLocalSearchParams<{
    id: string
    draftId: string
  }>()
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const detail = useGetV1GroupsByGroupIdItemizedDraftsByDraftId(
    id ?? "",
    draftId ?? "",
    {
      query: {
        enabled: Boolean(id && draftId),
        subscribed,
        refetchInterval: subscribed ? 5000 : false,
      },
    }
  )
  const group = successData(
    useGetV1GroupsByGroupId(id ?? "", {
      query: { enabled: Boolean(id), subscribed },
    }).data?.data
  )
  const me = successData(useGetV1Me({ query: { subscribed } }).data?.data)
  const draft = successData(detail.data?.data)
  const postedId = draft?.posted_expense_id
  useEffect(() => {
    if (subscribed && postedId) {
      router.replace({ pathname: "/expense/[id]", params: { id: postedId } })
    }
  }, [postedId, router, subscribed])
  const close = () => {
    if (router.canGoBack()) {
      router.back()
    } else if (id) {
      router.replace({ pathname: "/group/[id]", params: { id } })
    }
  }

  return (
    <SafeAreaView style={{ backgroundColor: colors.page, flex: 1 }}>
      <ScrollView
        contentContainerStyle={[contentColumn, styles.screen]}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title={draft?.description ?? "Itemized expense draft"}
          onBack={close}
        />
        {detail.isError ? (
          <ErrorNotice message="This draft could not be loaded." />
        ) : null}
        {draft && me && group && !postedId ? (
          <DraftClaims
            draft={draft}
            members={group.members ?? []}
            meId={me.id}
            onCancel={close}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

function DraftClaims({
  draft,
  members,
  meId,
  onCancel,
}: {
  draft: DraftBody
  members: GroupMemberBody[]
  meId: string
  onCancel: () => void
}) {
  const { colors } = useTheme()
  const client = useQueryClient()
  const [person, setPerson] = useState("")
  const [editing, setEditing] = useState(false)
  const creator = meId === draft.creator_id
  const actingId = person || meId
  const included = draft.participant_ids.includes(actingId)
  const confirmed = draft.confirmed_person_ids.includes(actingId)
  const remainingConfirmations =
    draft.participant_ids.length - draft.confirmed_person_ids.length
  const placeholders = creator
    ? members.filter(
        (member) =>
          member.is_placeholder && draft.participant_ids.includes(member.id)
      )
    : []
  const name = (id: string) =>
    id === meId
      ? "You"
      : (members.find((member) => member.id === id)?.name ?? "Former member")
  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => client.invalidateQueries(),
    onError: () => {
      void client.invalidateQueries()
    },
  })
  const finish = useMutation({
    mutationFn: (revision: number) =>
      postV1GroupsByGroupIdItemizedDraftsByDraftIdFinish(
        draft.group_id,
        draft.id,
        { revision }
      ),
    onSettled: () => client.invalidateQueries(),
  })
  const busy = change.isPending || finish.isPending
  const setClaim = (itemId: string, claimed: boolean) => {
    const operation = claimed
      ? deleteV1GroupsByGroupIdItemizedDraftsByDraftIdItemsByItemIdClaim
      : putV1GroupsByGroupIdItemizedDraftsByDraftIdItemsByItemIdClaim
    change.mutate(() =>
      operation(
        draft.group_id,
        draft.id,
        itemId,
        person ? { person_id: person } : undefined
      )
    )
  }
  const discard = () =>
    Alert.alert("Discard draft?", "This removes the draft and its claims.", [
      { text: "Keep draft", style: "cancel" },
      {
        text: "Discard draft",
        style: "destructive",
        onPress: () =>
          change.mutate(
            () =>
              deleteV1GroupsByGroupIdItemizedDraftsByDraftId(
                draft.group_id,
                draft.id,
                { revision: draft.revision }
              ),
            { onSuccess: onCancel }
          ),
      },
    ])

  return (
    <View style={styles.section}>
      {change.error ? <ErrorNotice message={change.error.message} /> : null}
      {editing ? (
        <EditDraft
          draft={draft}
          members={members}
          disabled={busy}
          onClose={() => setEditing(false)}
          onSave={(body) =>
            change.mutate(
              () =>
                putV1GroupsByGroupIdItemizedDraftsByDraftId(
                  draft.group_id,
                  draft.id,
                  body
                ),
              { onSuccess: () => setEditing(false) }
            )
          }
        />
      ) : (
        <>
          <View style={styles.row}>
            <AppText tone="muted" variant="small" style={styles.grow}>
              {draft.allocated_item_count} of {draft.items.length} items
              allocated ·{" "}
              {remainingConfirmations === 0
                ? "Everyone confirmed"
                : `${pluralize(remainingConfirmations, "person", "people")} still to confirm`}
            </AppText>
            <Money
              currency={draft.currency}
              amountMinor={draft.total_minor}
              tone="ink"
            />
          </View>
          {placeholders.length > 0 ? (
            <View style={styles.section}>
              <AppText tone="muted" variant="small">
                Claim as
              </AppText>
              <View style={styles.chips}>
                <Chip
                  label="Yourself"
                  selected={person === ""}
                  onPress={() => setPerson("")}
                />
                {placeholders.map((member) => (
                  <Chip
                    key={member.id}
                    label={member.name}
                    selected={person === member.id}
                    onPress={() => setPerson(member.id)}
                  />
                ))}
              </View>
            </View>
          ) : null}
          {draft.items.map((item) => {
            const checked = item.person_ids.includes(actingId)
            const disabled = !included || busy
            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked, disabled }}
                key={item.id}
                disabled={disabled}
                onPress={() => setClaim(item.id, checked)}
                style={[
                  styles.pill,
                  { borderColor: colors.border, backgroundColor: colors.card },
                ]}
              >
                <Ionicons
                  color={colors.accent}
                  name={checked ? "checkmark-circle" : "ellipse-outline"}
                  size={22}
                />
                <View style={styles.grow}>
                  <AppText>{item.name}</AppText>
                  <AppText tone="muted" variant="caption">
                    {item.person_ids.map(name).join(", ") || "Unclaimed"}
                  </AppText>
                </View>
                <Money
                  currency={draft.currency}
                  amountMinor={item.amount_minor}
                  tone="ink"
                />
              </Pressable>
            )
          })}
          {draft.estimated_shares.length > 0 ? (
            <View style={styles.section}>
              <AppText variant="small">Estimated shares</AppText>
              {draft.estimated_shares.map((share) => (
                <View style={styles.row} key={share.person_id}>
                  <AppText style={styles.grow}>{name(share.person_id)}</AppText>
                  <Money
                    currency={draft.currency}
                    amountMinor={share.owed_minor}
                    tone="ink"
                  />
                </View>
              ))}
            </View>
          ) : null}
          {included ? (
            <Button
              disabled={confirmed || busy}
              label={
                person
                  ? `${confirmed ? "Confirmed" : "Confirm"} for ${name(person)}`
                  : confirmed
                    ? "Confirmed"
                    : "Done claiming"
              }
              onPress={() =>
                change.mutate(() =>
                  postV1GroupsByGroupIdItemizedDraftsByDraftIdConfirm(
                    draft.group_id,
                    draft.id,
                    {
                      revision: draft.revision,
                      person_id: person || undefined,
                    }
                  )
                )
              }
            />
          ) : null}
          {creator ? (
            <>
              <View style={styles.row}>
                <Button
                  disabled={remainingConfirmations > 0 || busy}
                  label="Finish expense"
                  onPress={() => finish.mutate(draft.revision)}
                />
                {finish.error && finish.variables === draft.revision ? (
                  <AppText
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    style={styles.grow}
                    tone="owe"
                    variant="small"
                  >
                    {finish.error.message}
                  </AppText>
                ) : null}
              </View>
              <View style={styles.chips}>
                <Button
                  disabled={busy}
                  label="Edit draft"
                  variant="secondary"
                  onPress={() => setEditing(true)}
                />
                <Button
                  disabled={busy}
                  label="Cancel draft"
                  variant="ghost"
                  onPress={discard}
                />
              </View>
            </>
          ) : null}
        </>
      )}
    </View>
  )
}

function EditDraft({
  draft,
  members,
  disabled,
  onSave,
  onClose,
}: {
  draft: DraftBody
  members: GroupMemberBody[]
  disabled: boolean
  onSave: (body: UpdateDraftRequestBody) => void
  onClose: () => void
}) {
  const { colors } = useTheme()
  const [revision] = useState(draft.revision)
  const [description, setDescription] = useState(draft.description)
  const [items, setItems] = useState(() =>
    draft.items.map((item) => ({
      id: item.id,
      key: item.id,
      name: item.name,
      amount: fromMinor(item.amount_minor, draft.currency),
      shared: item.shared,
    }))
  )
  const [nextKey, setNextKey] = useState(0)
  const [participants, setParticipants] = useState(() =>
    draft.participant_ids.filter((id) =>
      members.some((member) => !member.is_deleted && member.id === id)
    )
  )
  const [extras, setExtras] = useState(
    fromMinor(draft.extras_minor, draft.currency)
  )
  const [error, setError] = useState("")
  const [payer, setPayer] = useState(
    draft.payers.length === 1 ? (draft.payers[0]?.person_id ?? "") : ""
  )
  const eligible = members.filter((member) => !member.is_deleted)
  const inputStyle = [
    styles.input,
    { borderColor: colors.border, color: colors.ink },
  ]
  const updateItem = (key: string, patch: Partial<(typeof items)[number]>) =>
    setItems(
      items.map((item) => (item.key === key ? { ...item, ...patch } : item))
    )
  const save = () => {
    const lines = items.map((item) => ({
      id: item.id || undefined,
      name: item.name.trim(),
      shared: item.shared,
      amount_minor: parseMinor(item.amount, draft.currency) ?? 0,
    }))
    const extraAmount = parseMinor(extras || "0", draft.currency)
    if (
      !description.trim() ||
      !participants.length ||
      !lines.length ||
      lines.some((item) => !item.name || item.amount_minor <= 0) ||
      extraAmount === null ||
      extraAmount < 0
    ) {
      setError(
        "Add a description, eligible participants, and a positive amount for every item."
      )
      return
    }
    const total = lines.reduce(
      (sum, item) => sum + item.amount_minor,
      extraAmount
    )
    onSave({
      category: draft.category,
      currency: draft.currency,
      date: draft.date,
      description,
      extras_minor: extraAmount,
      items: lines,
      notes: draft.notes,
      participant_ids: participants,
      payers: payer ? [{ person_id: payer, paid_minor: total }] : draft.payers,
      revision,
      total_minor: total,
    })
  }
  return (
    <View style={styles.section}>
      <TextInput
        accessibilityLabel="Description"
        style={inputStyle}
        value={description}
        onChangeText={setDescription}
      />
      {items.map((item) => (
        <View style={styles.section} key={item.key}>
          <View style={styles.row}>
            <TextInput
              accessibilityLabel="Item name"
              style={[inputStyle, styles.grow]}
              value={item.name}
              onChangeText={(value) => updateItem(item.key, { name: value })}
            />
            <TextInput
              accessibilityLabel="Item amount"
              inputMode="decimal"
              style={[inputStyle, styles.amount]}
              value={item.amount}
              onChangeText={(value) => updateItem(item.key, { amount: value })}
            />
            <Button
              accessibilityLabel="Remove item"
              label="Remove"
              variant="ghost"
              onPress={() =>
                setItems(items.filter((line) => item.key !== line.key))
              }
            />
          </View>
          <Chip
            label="Split among everyone"
            selected={item.shared}
            onPress={() => updateItem(item.key, { shared: !item.shared })}
          />
        </View>
      ))}
      <Button
        label="Add item"
        variant="secondary"
        onPress={() => {
          setItems([
            ...items,
            {
              id: "",
              key: `new-${nextKey}`,
              name: "",
              amount: "",
              shared: false,
            },
          ])
          setNextKey(nextKey + 1)
        }}
      />
      <AppText variant="small">Tax, tip and fees</AppText>
      <TextInput
        accessibilityLabel="Tax, tip and fees"
        inputMode="decimal"
        style={inputStyle}
        value={extras}
        onChangeText={setExtras}
      />
      <AppText variant="small">Included people</AppText>
      <View style={styles.chips}>
        {eligible.map((member) => (
          <Chip
            key={member.id}
            label={member.name}
            selected={participants.includes(member.id)}
            onPress={() =>
              setParticipants(
                participants.includes(member.id)
                  ? participants.filter((id) => id !== member.id)
                  : [...participants, member.id]
              )
            }
          />
        ))}
      </View>
      <AppText variant="small">Payer</AppText>
      <View style={styles.chips}>
        <Chip
          label="Keep recorded payers"
          selected={!payer}
          onPress={() => setPayer("")}
        />
        {eligible.map((member) => (
          <Chip
            key={member.id}
            label={member.name}
            selected={payer === member.id}
            onPress={() => setPayer(member.id)}
          />
        ))}
      </View>
      {error ? <ErrorNotice message={error} /> : null}
      <Button disabled={disabled} label="Save changes" onPress={save} />
      <Button label="Back" variant="ghost" onPress={onClose} />
    </View>
  )
}

const styles = StyleSheet.create({
  amount: { width: 76 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  grow: { flex: 1 },
  input: {
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 10,
  },
  pill: {
    alignItems: "center",
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  row: { alignItems: "center", flexDirection: "row", gap: 8 },
  screen: { gap: 16, paddingHorizontal: 20, paddingBottom: 24 },
  section: { gap: 10 },
})
