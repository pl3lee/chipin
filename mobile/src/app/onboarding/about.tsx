import { useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { ScrollView, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { CurrencyPicker } from "@/components/currency-picker"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { useCompleteOnboarding } from "@/components/onboarding/complete"
import { FlowBack } from "@/components/onboarding/flow-back"
import { useTarget } from "@/components/onboarding/target"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { useGetV1Me, usePatchV1Me } from "@/generated/api/client"
import type { MeResponseBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { deviceCurrency } from "@/lib/locale-currency"
import {
  aboutNext,
  aboutPrefill,
  aboutSkip,
  afterComplete,
} from "@/lib/onboarding"
import {
  MAX_PROFILE_NAME_LENGTH,
  validateProfileName,
} from "@/lib/settings-profile"
import { useTheme } from "@/theme/use-theme"

export default function AboutScreen() {
  const params = useLocalSearchParams<{ invite?: string }>()
  const invite =
    typeof params.invite === "string" && params.invite !== ""
      ? params.invite
      : null
  const { colors } = useTheme()
  const meQuery = useGetV1Me()
  const me = successData(meQuery.data?.data)
  const target = useTarget()

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          gap: 20,
          paddingBottom: 32,
          paddingHorizontal: 20,
          paddingTop: 8,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <FlowBack onPress={() => target({ kind: "back" })} />

        {meQuery.isLoading ? <SkeletonList rows={2} /> : null}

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
  const complete = useCompleteOnboarding()
  const target = useTarget()
  const [prefill] = useState(() => aboutPrefill(me, deviceCurrency()))
  const [name, setName] = useState(prefill.name)
  const [currency, setCurrency] = useState(prefill.currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    const error = validateProfileName(name)
    setNameError(error)
    if (error !== null) {
      return
    }

    setBusy(true)
    setNotice(null)
    try {
      await updateMe.mutateAsync({
        data: { default_currency: currency, name: name.trim() },
      })
      await queryClient.invalidateQueries()
      target(aboutNext(invite))
    } catch (caught) {
      setNotice(
        describeError(caught, "Your details were not saved. Try again.")
      )
    } finally {
      setBusy(false)
    }
  }

  const skip = async () => {
    setBusy(true)
    setNotice(null)
    const ok = await complete()
    setBusy(false)
    const outcome = afterComplete("skip", ok, aboutSkip(invite))
    if (outcome.kind === "leave") {
      target(outcome.target)
    }
  }

  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 8 }}>
        <AppText variant="display">About you</AppText>
        <AppText tone="muted">
          The name on your expenses, and the currency new groups and expenses
          start in.
        </AppText>
      </View>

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
          disabled={busy}
          onChange={setCurrency}
          value={currency}
        />
        <AppText tone="muted" variant="caption">
          You can change both later in Settings.
        </AppText>
      </View>

      {notice ? (
        <AppText role="alert" tone="owe" variant="small">
          {notice}
        </AppText>
      ) : null}

      <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
        <Button
          label={busy ? "Saving…" : "Continue"}
          loading={busy}
          onPress={() => void save()}
          style={{ flex: 1 }}
        />
        <Button
          disabled={busy}
          label="Skip"
          onPress={() => void skip()}
          variant="ghost"
        />
      </View>
    </View>
  )
}
