import {
  ABOUT_YOU_BODY,
  ABOUT_YOU_FOOTER,
  ABOUT_YOU_TITLE,
  NOTIFY_EXPENSE_LABEL,
} from "@chipin/core/first-run"
import type { MeResponseBody } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { useFocusEffect, useLocalSearchParams } from "expo-router"
import { useCallback, useState } from "react"
import { Switch, View } from "react-native"

import { Button, ButtonSkeleton } from "@/components/button"
import { CurrencyPicker } from "@/components/currency-picker"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { Notice } from "@/components/notice"
import { FlowBack } from "@/components/onboarding/flow-back"
import { useTarget } from "@/components/onboarding/target"
import { Screen } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField, TextFieldSkeleton } from "@/components/text-field"
import {
  getGetV1MeQueryKey,
  type getV1MeResponse,
  useGetV1Me,
  usePatchV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { deviceCurrency } from "@/lib/locale-currency"
import {
  aboutNext,
  aboutPrefill,
  aboutSkip,
  shouldAskPushPermission,
} from "@/lib/onboarding"
import type { PushPermissionState } from "@/lib/push-permission"
import {
  MAX_PROFILE_NAME_LENGTH,
  validateProfileName,
} from "@/lib/settings-profile"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import {
  askPushPermission,
  readPushPermission,
} from "@/notifications/push-devices"
import { useFinishOnboarding } from "@/session/onboarding"
import { recordAboutSaved, recordSetupSkipped } from "@/session/store"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const FORM_GAP = 20
const FIELD_GAP = 6
const NAME_LABEL_WIDTH = 40
const CURRENCY_LABEL_WIDTH = 104

export default function AboutScreen() {
  const params = useLocalSearchParams<{
    invite?: string
    pasted?: string
    standalone?: string
  }>()
  const invite =
    typeof params.invite === "string" && params.invite !== ""
      ? params.invite
      : null
  const pasted =
    typeof params.pasted === "string" && params.pasted !== ""
      ? params.pasted
      : null
  const standalone = params.standalone === "1"
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const me = successData(meQuery.data?.data)
  const target = useTarget()

  if (meQuery.isLoading) {
    return (
      <Screen>
        <FlowBack onPress={() => target({ kind: "back" })} />
        <AboutFormSkeleton />
      </Screen>
    )
  }

  if (meQuery.error) {
    return (
      <Screen>
        <FlowBack onPress={() => target({ kind: "back" })} />
        <ErrorNotice
          message={describeError(meQuery.error)}
          onRetry={() => void meQuery.refetch()}
        />
      </Screen>
    )
  }

  if (me) {
    return (
      <AboutForm
        invite={invite}
        key={me.id}
        me={me}
        pasted={pasted}
        standalone={standalone}
      />
    )
  }

  return (
    <Screen>
      <FlowBack onPress={() => target({ kind: "back" })} />
      <EmptyState
        actionLabel="Go back"
        body="Sign in again to finish setting up your account."
        onAction={() => target({ kind: "back" })}
        title="Your details are not available"
      />
    </Screen>
  )
}

function AboutForm({
  invite,
  me,
  pasted,
  standalone,
}: {
  invite: string | null
  me: MeResponseBody
  pasted: string | null
  standalone: boolean
}) {
  const { colors } = useTheme()
  const queryClient = useQueryClient()
  const updateMe = usePatchV1Me()
  const finish = useFinishOnboarding()
  const target = useTarget()
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardHeight)
  const [prefill] = useState(() => aboutPrefill(me, deviceCurrency()))
  const [name, setName] = useState(prefill.name)
  const [currency, setCurrency] = useState(prefill.currency)
  const [notify, setNotify] = useState(true)
  const [permission, setPermission] = useState<PushPermissionState | null>(null)

  useFocusEffect(
    useCallback(() => {
      let live = true
      void readPushPermission().then((value) => {
        if (live) {
          setPermission(value)
        }
      })
      return () => {
        live = false
      }
    }, [])
  )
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
      recordAboutSaved(me.id)
      if (invite !== null) {
        finish(me)
      } else if (shouldAskPushPermission({ notify, permission })) {
        setPermission(await askPushPermission())
      }
      target(aboutNext({ invite, pasted, standalone }))
    } catch (caught) {
      setNotice(
        describeError(caught, "Your details were not saved. Try again.")
      )
    } finally {
      setSaving(false)
    }
  }

  const skip = () => {
    if (standalone) {
      target(aboutSkip({ invite, pasted, standalone }))
      return
    }
    finish(me)
    recordSetupSkipped(me.id)
    target(aboutSkip({ invite, pasted, standalone }))
  }

  return (
    <Screen scrollRef={scrollRef}>
      <ScreenHeader
        onBack={() => target({ kind: "back" })}
        right={
          <HeaderAction accessibilityLabel="Skip" label="Skip" onPress={skip} />
        }
      />

      <View style={{ gap: FORM_GAP }}>
        <AboutHeader />

        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.card,
            borderWidth: 1,
            gap: 16,
            padding: 16,
          }}
        >
          <View onLayout={remember("name")}>
            <TextField
              autoCapitalize="words"
              error={nameError}
              hint="Enter your name to continue."
              label="Name"
              maxLength={MAX_PROFILE_NAME_LENGTH}
              onBlur={releaseOnBlur("name")}
              onChangeText={(value) => {
                setName(value)
                setNameError(null)
              }}
              onFocus={revealOnFocus("name")}
              placeholder="Your name"
              value={name}
            />
          </View>

          <CurrencyPicker
            disabled={saving}
            onChange={setCurrency}
            value={currency}
          />

          {invite === null && permission === "undetermined" ? (
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: 12,
                minHeight: 44,
              }}
            >
              <AppText style={{ flex: 1 }} variant="body">
                {NOTIFY_EXPENSE_LABEL}
              </AppText>
              <Switch
                accessibilityLabel={NOTIFY_EXPENSE_LABEL}
                disabled={saving}
                ios_backgroundColor={colors.cardAlt}
                onValueChange={setNotify}
                thumbColor={notify ? colors.accent : colors.card}
                trackColor={{ false: colors.cardAlt, true: colors.accentSoft }}
                value={notify}
              />
            </View>
          ) : null}
        </View>

        {notice ? <Notice message={notice} tone="error" /> : null}

        <View style={{ gap: 8 }}>
          <Button
            label={saving ? "Saving…" : "Continue"}
            loading={saving}
            onPress={() => void save()}
          />
          <AppText
            style={{ textAlign: "center" }}
            tone="muted"
            variant="caption"
          >
            {ABOUT_YOU_FOOTER}
          </AppText>
        </View>
      </View>
    </Screen>
  )
}

function AboutHeader() {
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="display">{ABOUT_YOU_TITLE}</AppText>
      <AppText tone="muted">{ABOUT_YOU_BODY}</AppText>
    </View>
  )
}

function AboutFormSkeleton() {
  return (
    <View style={{ gap: FORM_GAP }}>
      <AboutHeader />

      <View style={{ gap: FIELD_GAP }}>
        <TextFieldSkeleton label={NAME_LABEL_WIDTH} />
      </View>

      <View style={{ gap: FIELD_GAP }}>
        <TextFieldSkeleton label={CURRENCY_LABEL_WIDTH} />
        <SkeletonText variant="caption" width="65%" />
      </View>

      <ButtonSkeleton />
    </View>
  )
}
