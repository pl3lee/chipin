import { useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams } from "expo-router"
import { useState } from "react"
import type { DimensionValue, ViewStyle } from "react-native"
import { ScrollView, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { CurrencyPicker } from "@/components/currency-picker"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { useKeyboardHeight } from "@/components/keyboard"
import { Notice } from "@/components/notice"
import { FlowBack } from "@/components/onboarding/flow-back"
import { useTarget } from "@/components/onboarding/target"
import { contentColumn } from "@/components/screen"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { FIELD_HEIGHT, TextField } from "@/components/text-field"
import {
  getGetV1MeQueryKey,
  type getV1MeResponse,
  useGetV1Me,
  usePatchV1Me,
} from "@/generated/api/client"
import type { MeResponseBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { deviceCurrency } from "@/lib/locale-currency"
import { aboutNext, aboutPrefill, aboutSkip } from "@/lib/onboarding"
import {
  MAX_PROFILE_NAME_LENGTH,
  validateProfileName,
} from "@/lib/settings-profile"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useFinishOnboarding } from "@/session/onboarding"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const FORM_GAP = 20
const FIELD_GAP = 6
const NAME_LABEL_WIDTH = 40
const CURRENCY_LABEL_WIDTH = 104
const BUTTON_HEIGHT = 48
const SKIP_BUTTON_WIDTH = 68

const buttonRow: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 12,
}

export default function AboutScreen() {
  const params = useLocalSearchParams<{ invite?: string }>()
  const invite =
    typeof params.invite === "string" && params.invite !== ""
      ? params.invite
      : null
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const me = successData(meQuery.data?.data)
  const target = useTarget()
  const keyboardHeight = useKeyboardHeight()

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <View style={{ flex: 1, paddingBottom: keyboardHeight }}>
        <ScrollView
          contentContainerStyle={{
            ...contentColumn,
            flexGrow: 1,
            gap: 20,
            paddingBottom: 32,
            paddingHorizontal: 20,
            paddingTop: 8,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <FlowBack onPress={() => target({ kind: "back" })} />

          {meQuery.isLoading ? <AboutFormSkeleton /> : null}

          {!meQuery.isLoading && meQuery.error ? (
            <ErrorNotice
              message={describeError(meQuery.error)}
              onRetry={() => void meQuery.refetch()}
            />
          ) : null}

          {me ? <AboutForm invite={invite} key={me.id} me={me} /> : null}

          {!meQuery.isLoading && me === null && !meQuery.error ? (
            <EmptyState
              actionLabel="Go back"
              body="Sign in again to finish setting up your account."
              onAction={() => target({ kind: "back" })}
              title="Your details are not available"
            />
          ) : null}
        </ScrollView>
      </View>
    </SafeAreaView>
  )
}

function AboutForm({
  invite,
  me,
}: {
  invite: string | null
  me: MeResponseBody
}) {
  const queryClient = useQueryClient()
  const updateMe = usePatchV1Me()
  const finish = useFinishOnboarding()
  const target = useTarget()
  const [prefill] = useState(() => aboutPrefill(me, deviceCurrency()))
  const [name, setName] = useState(prefill.name)
  const [currency, setCurrency] = useState(prefill.currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const error = validateProfileName(name)
    setNameError(error)
    if (error !== null) {
      return
    }

    setSaving(true)
    setNotice(null)
    try {
      const updated = await updateMe.mutateAsync({
        data: { default_currency: currency, name: name.trim() },
      })
      queryClient.setQueryData<getV1MeResponse>(getGetV1MeQueryKey(), updated)
      void queryClient.invalidateQueries()
      if (invite !== null) {
        finish(me)
      }
      target(aboutNext(invite))
    } catch (caught) {
      setNotice(
        describeError(caught, "Your details were not saved. Try again.")
      )
    } finally {
      setSaving(false)
    }
  }

  const skip = () => {
    finish(me)
    target(aboutSkip(invite))
  }

  return (
    <View style={{ gap: FORM_GAP }}>
      <AboutHeader />

      <TextField
        autoCapitalize="words"
        error={nameError}
        hint="Everyone you share expenses with sees this name."
        label="Name"
        maxLength={MAX_PROFILE_NAME_LENGTH}
        onChangeText={(value) => {
          setName(value)
          setNameError(null)
        }}
        placeholder="Ada Lovelace"
        value={name}
      />

      <View style={{ gap: 6 }}>
        <CurrencyPicker
          disabled={saving}
          onChange={setCurrency}
          value={currency}
        />
        <AppText tone="muted" variant="caption">
          You can change both later in Settings.
        </AppText>
      </View>

      {notice ? <Notice message={notice} tone="error" /> : null}

      <View style={buttonRow}>
        <Button
          label={saving ? "Saving…" : "Continue"}
          loading={saving}
          onPress={() => void save()}
          style={{ flex: 1 }}
        />
        <Button disabled={saving} label="Skip" onPress={skip} variant="ghost" />
      </View>
    </View>
  )
}

function AboutHeader() {
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="display">About you</AppText>
      <AppText tone="muted">
        The name on your expenses, and the currency new groups and expenses
        start in.
      </AppText>
    </View>
  )
}

function FieldSkeleton({
  hintWidth,
  labelWidth,
}: {
  hintWidth: DimensionValue
  labelWidth: number
}) {
  return (
    <View style={{ gap: FIELD_GAP }}>
      <SkeletonText variant="small" width={labelWidth} />
      <SkeletonBlock
        height={FIELD_HEIGHT}
        radius={radii.control}
        width="100%"
      />
      <SkeletonText variant="small" width={hintWidth} />
    </View>
  )
}

function AboutFormSkeleton() {
  return (
    <View style={{ gap: FORM_GAP }}>
      <AboutHeader />

      <FieldSkeleton hintWidth="85%" labelWidth={NAME_LABEL_WIDTH} />

      <View style={{ gap: FIELD_GAP }}>
        <SkeletonText variant="small" width={CURRENCY_LABEL_WIDTH} />
        <SkeletonBlock
          height={FIELD_HEIGHT}
          radius={radii.control}
          width="100%"
        />
        <SkeletonText variant="caption" width="65%" />
      </View>

      <View style={buttonRow}>
        <View style={{ flex: 1 }}>
          <SkeletonBlock
            height={BUTTON_HEIGHT}
            radius={radii.control}
            width="100%"
          />
        </View>
        <SkeletonBlock
          height={BUTTON_HEIGHT}
          radius={radii.control}
          width={SKIP_BUTTON_WIDTH}
        />
      </View>
    </View>
  )
}
