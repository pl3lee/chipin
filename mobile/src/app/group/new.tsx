import {
  formatPercent,
  parseWeight,
  weightPreview,
} from "@chipin/core/default-split"
import {
  DISCARD_GROUP_CONFIRM,
  DISCARD_GROUP_DESCRIPTION,
  DISCARD_GROUP_KEEP_EDITING,
  DISCARD_GROUP_TITLE,
} from "@chipin/core/discard-group"
import type { UpdateGroupRequestBody } from "@chipin/core/generated/model"
import { DEFAULT_GROUP_KIND, type GroupKind } from "@chipin/core/group-kind"
import { DEFAULT_CURRENCY } from "@chipin/core/money"
import { displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { usePreventRemove, useRouter } from "expo-router"
import { useRef, useState } from "react"
import { Pressable, Switch, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import { CurrencyPicker } from "@/components/currency-picker"
import { GroupKindPicker } from "@/components/groups/group-kind-picker"
import { PersonSearch } from "@/components/groups/person-search"
import { Segmented } from "@/components/groups/segmented"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { contentColumn, Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { useToast } from "@/components/toast"
import {
  useGetV1Me,
  usePatchV1GroupsByGroupId,
  usePostV1Groups,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import {
  createWeightPayload,
  type DraftMember,
  memberPayload,
} from "@/lib/group-create"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { askPushPermission } from "@/notifications/push-devices"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const draftName = (draft: DraftMember, meName: string): string => {
  switch (draft.type) {
    case "me":
      return meName
    case "person":
    case "new":
      return draft.name
    default:
      return meName
  }
}

export default function NewGroupScreen() {
  const { colors } = useTheme()
  const router = useRouter()
  const queryClient = useQueryClient()
  const toast = useToast()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const createGroup = usePostV1Groups()
  const updateGroup = usePatchV1GroupsByGroupId()

  const me = successData(meQuery.data?.data)
  const myName = displayName(me, me?.id ?? "", "You")

  const [name, setName] = useState("")
  const [kind, setKind] = useState<GroupKind>(DEFAULT_GROUP_KIND)
  const [currency, setCurrency] = useState<string | null>(null)
  const [simplifyDebts, setSimplifyDebts] = useState(true)
  const [splitMode, setSplitMode] = useState<"equal" | "weighted">("equal")
  const [weights, setWeights] = useState<Record<string, string>>({ me: "1" })
  const [drafts, setDrafts] = useState<DraftMember[]>([])
  const [nameError, setNameError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState<{
    key: string
    message: string
  } | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const insets = useSafeAreaInsets()
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef, scrollToKey } =
    useScrollToFocused(keyboardHeight)
  const [submitting, setSubmitting] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const pendingDiscard = useRef<(() => void) | null>(null)

  const selectedCurrency = currency ?? me?.default_currency ?? DEFAULT_CURRENCY
  const dirty =
    name.trim().length > 0 ||
    kind !== DEFAULT_GROUP_KIND ||
    (currency !== null &&
      currency !== (me?.default_currency ?? DEFAULT_CURRENCY)) ||
    !simplifyDebts ||
    splitMode !== "equal" ||
    drafts.length > 0 ||
    JSON.stringify(weights) !== JSON.stringify({ me: "1" })

  const askDiscard = (onDiscard: () => void) => {
    pendingDiscard.current = onDiscard
    setDiscardOpen(true)
  }

  const disablePrevention = usePreventRemove(
    dirty || submitting,
    ({ repeat }) => {
      if (submitting) {
        return
      }
      askDiscard(repeat)
    }
  )

  const attemptClose = () => {
    if (submitting) {
      return
    }
    if (dirty) {
      askDiscard(() => {
        disablePrevention()
        router.back()
      })
      return
    }
    router.back()
  }
  const allDrafts: DraftMember[] = [{ key: "me", type: "me" }, ...drafts]
  const weightOf = (key: string) => parseWeight(weights[key] ?? "1")
  const previews = new Map(
    weightPreview(
      allDrafts.map((draft) => ({
        personId: draft.key,
        weight: weightOf(draft.key) ?? 0,
      }))
    ).map((entry) => [entry.personId, entry.percent])
  )
  const invalidWeights =
    splitMode === "weighted" &&
    allDrafts.some((draft) => weightOf(draft.key) === null)

  const addPerson = (person: {
    id: string
    is_placeholder: boolean
    name: string
  }) => {
    setDrafts((current) =>
      current.some(
        (draft) => draft.type === "person" && draft.personId === person.id
      )
        ? current
        : [
            ...current,
            {
              isPlaceholder: person.is_placeholder,
              key: person.id,
              name: person.name,
              personId: person.id,
              type: "person",
            },
          ]
    )
  }

  const addPlaceholder = (newName: string) => {
    setDrafts((current) => [
      ...current,
      {
        email: "",
        key: `new-${Date.now()}-${current.length}`,
        name: newName,
        type: "new",
      },
    ])
  }

  const removeDraft = (key: string) => {
    setDrafts((current) => current.filter((draft) => draft.key !== key))
  }

  const submit = async () => {
    const trimmed = name.trim()
    if (trimmed.length === 0) {
      setNameError("Give the group a name.")
      scrollToKey("name")
      return
    }
    if (trimmed.length > 80) {
      setNameError("Keep the name under 80 characters.")
      scrollToKey("name")
      return
    }

    const invalidEmail = drafts.find(
      (draft) =>
        draft.type === "new" &&
        draft.email.trim().length > 0 &&
        !EMAIL_PATTERN.test(draft.email.trim())
    )
    if (invalidEmail?.type === "new") {
      setEmailError({
        key: invalidEmail.key,
        message: `"${invalidEmail.email.trim()}" is not a valid email address.`,
      })
      return
    }

    setNameError(null)
    setEmailError(null)
    setFormError(null)
    setSubmitting(true)
    try {
      const response = await createGroup.mutateAsync({
        data: {
          default_currency: selectedCurrency,
          kind,
          members: memberPayload(allDrafts),
          name: trimmed,
        },
      })
      if (response.status !== 200) {
        throw new Error("The group could not be created.")
      }

      const created = response.data
      const extras: UpdateGroupRequestBody = {}
      if (splitMode === "weighted" && me) {
        const entries = new Map(
          allDrafts.map((draft) => [draft.key, weightOf(draft.key) ?? 1])
        )
        extras.default_weights = createWeightPayload(
          created.members ?? [],
          allDrafts,
          me.id,
          entries
        )
      }
      if (!simplifyDebts) {
        extras.simplify_debts = false
      }

      if (Object.keys(extras).length > 0) {
        try {
          await updateGroup.mutateAsync({ data: extras, groupId: created.id })
        } catch (error) {
          toast.show({
            message: `Its split could not be saved. ${describeError(error)}`,
          })
        }
      }

      void queryClient.invalidateQueries()
      disablePrevention()
      router.replace(`/group/${created.id}?invite=1`)
      void askPushPermission()
    } catch (error) {
      setFormError(describeError(error, "The group could not be created."))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Screen
      header={
        <ScreenHeader
          right={
            <HeaderAction
              accessibilityLabel="Cancel"
              label="Cancel"
              onPress={attemptClose}
            />
          }
          title="New group"
        />
      }
      scrollRef={scrollRef}
      footer={
        <View
          style={{
            backgroundColor: colors.page,
            borderTopColor: colors.border,
            borderTopWidth: 1,
            paddingBottom: keyboardHeight > 0 ? 12 : insets.bottom + 12,
            paddingHorizontal: 20,
            paddingTop: 12,
          }}
        >
          <View style={[contentColumn, { gap: 10 }]}>
            {formError ? (
              <AppText tone="owe" variant="small">
                {formError}
              </AppText>
            ) : null}
            <Button
              disabled={submitting || invalidWeights}
              label={submitting ? "Creating…" : "Create group"}
              onPress={() => void submit()}
            />
          </View>
        </View>
      }
    >
      <View onLayout={remember("name")}>
        <TextField
          autoCapitalize="words"
          autoFocus
          error={nameError}
          label="Name"
          maxLength={80}
          onBlur={releaseOnBlur("name")}
          onChangeText={(value) => {
            setName(value)
            setNameError(null)
          }}
          onFocus={revealOnFocus("name")}
          placeholder="Maple Street"
          value={name}
        />
      </View>

      <View style={{ gap: 8 }}>
        <AppText tone="muted" variant="small">
          Kind
        </AppText>
        <GroupKindPicker onChange={setKind} value={kind} />
      </View>

      <View style={{ gap: 10 }}>
        <AppText tone="muted" variant="small">
          People
        </AppText>

        {allDrafts.map((draft, index) => {
          const label = draftName(draft, myName)
          const isMe = draft.type === "me"

          return (
            <View
              key={draft.key}
              style={{
                borderTopColor: colors.border,
                borderTopWidth: index === 0 ? 0 : 1,
                gap: 8,
                paddingTop: index === 0 ? 0 : 10,
              }}
            >
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 10,
                }}
              >
                <Avatar
                  id={draft.type === "me" ? (me?.id ?? "me") : draft.key}
                  isPlaceholder={draft.type === "new"}
                  name={isMe && me?.name.trim() ? me.name : label}
                  size={32}
                />
                <View style={{ flex: 1 }}>
                  <AppText numberOfLines={1} variant="small">
                    {label}
                  </AppText>
                  <AppText numberOfLines={1} tone="muted" variant="caption">
                    {isMe
                      ? "You are always a member"
                      : draft.type === "person"
                        ? draft.isPlaceholder
                          ? "Placeholder"
                          : "ChipIn member"
                        : "New placeholder"}
                  </AppText>
                </View>
                {isMe ? null : (
                  <Pressable
                    accessibilityLabel={`Remove ${label}`}
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => removeDraft(draft.key)}
                    style={({ pressed }) => ({
                      justifyContent: "center",
                      minHeight: 44,
                      opacity: pressed ? 0.6 : 1,
                      paddingHorizontal: 8,
                    })}
                  >
                    <AppText tone="muted" variant="small">
                      Remove
                    </AppText>
                  </Pressable>
                )}
              </View>

              {draft.type === "new" ? (
                <TextField
                  autoCapitalize="none"
                  error={
                    emailError?.key === draft.key
                      ? emailError.message
                      : undefined
                  }
                  keyboardType="email-address"
                  label={`Email for ${draft.name} (optional)`}
                  onChangeText={(value) => {
                    setEmailError((current) =>
                      current?.key === draft.key ? null : current
                    )
                    setDrafts((current) =>
                      current.map((entry) =>
                        entry.key === draft.key && entry.type === "new"
                          ? { ...entry, email: value }
                          : entry
                      )
                    )
                  }}
                  placeholder="them@example.com"
                  value={draft.email}
                />
              ) : null}
            </View>
          )
        })}

        <PersonSearch
          excludeIds={drafts.flatMap((draft) =>
            draft.type === "person" ? [draft.personId] : []
          )}
          inputLabel="Search or add people"
          onCreate={addPlaceholder}
          onSelect={addPerson}
        />
        <AppText tone="muted" variant="caption">
          New people become placeholders you can invite later.
        </AppText>
      </View>

      <CurrencyPicker onChange={setCurrency} value={selectedCurrency} />

      <View style={{ gap: 10 }}>
        <AppText tone="muted" variant="small">
          Default split
        </AppText>
        <Segmented
          onChange={setSplitMode}
          options={[
            { id: "equal", label: "Equal" },
            { id: "weighted", label: "Weighted" },
          ]}
          value={splitMode}
        />

        {splitMode === "weighted" ? (
          allDrafts.map((draft) => (
            <View
              key={draft.key}
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: 10,
              }}
            >
              <AppText numberOfLines={1} style={{ flex: 1 }} variant="small">
                {draftName(draft, myName)}
              </AppText>
              <AppText tone="muted" variant="caption">
                {formatPercent(previews.get(draft.key) ?? 0)}
              </AppText>
              <TextInput
                accessibilityLabel={`Default weight for ${draftName(draft, myName)}`}
                keyboardType="number-pad"
                maxLength={3}
                onChangeText={(value) =>
                  setWeights((current) => ({
                    ...current,
                    [draft.key]: value,
                  }))
                }
                selectionColor={colors.accent}
                style={{
                  backgroundColor: colors.card,
                  borderColor: colors.fieldBorder,
                  borderRadius: radii.control,
                  borderWidth: 1,
                  color: colors.ink,
                  fontFamily: "GeistMono_400Regular",
                  fontSize: 14,
                  height: 44,
                  paddingHorizontal: 8,
                  textAlign: "right",
                  width: 56,
                }}
                value={weights[draft.key] ?? "1"}
              />
            </View>
          ))
        ) : (
          <AppText tone="muted" variant="caption">
            New expenses in this group start with equal shares.
          </AppText>
        )}

        {invalidWeights ? (
          <AppText tone="owe" variant="small">
            Weights are positive whole numbers.
          </AppText>
        ) : null}
      </View>

      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: simplifyDebts }}
        onPress={() => setSimplifyDebts((current) => !current)}
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: 12,
          justifyContent: "space-between",
          minHeight: 44,
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="small">Simplify debts</AppText>
          <AppText tone="muted" variant="caption">
            Fewer transfers settle the whole group.
          </AppText>
        </View>
        <Switch
          accessible={false}
          importantForAccessibility="no"
          ios_backgroundColor={colors.cardAlt}
          pointerEvents="none"
          thumbColor={simplifyDebts ? colors.accent : colors.card}
          trackColor={{ false: colors.cardAlt, true: colors.accentSoft }}
          value={simplifyDebts}
        />
      </Pressable>
      <ConfirmSheet
        cancelLabel={DISCARD_GROUP_KEEP_EDITING}
        confirmLabel={DISCARD_GROUP_CONFIRM}
        destructive
        message={DISCARD_GROUP_DESCRIPTION}
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          const run = pendingDiscard.current
          pendingDiscard.current = null
          run?.()
        }}
        title={DISCARD_GROUP_TITLE}
        visible={discardOpen}
      />
    </Screen>
  )
}
