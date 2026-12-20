import {
  balancesAlreadyInCurrency,
  type ConversionLegScope,
  canConvertBalances,
  conversionAlreadyInCurrencyNotice,
  conversionHeading,
  conversionPreviewNote,
  conversionRateLine,
  conversionToastMessage,
  debtBalances,
} from "@chipin/core/conversion"
import { todayISO } from "@chipin/core/date"
import { isRetryableError } from "@chipin/core/errors"
import type {
  ConversionResponseBody,
  ConvertBody,
  MoneyBody,
} from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import {
  onlineManager,
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router"
import { useLayoutEffect, useRef, useState } from "react"
import { View } from "react-native"
import { ApiError } from "@/api/api-error"
import { Button } from "@/components/button"
import {
  ConversionLegs,
  ConversionLegsSkeleton,
} from "@/components/conversion/conversion-legs"
import {
  CurrencyPicker,
  CurrencyPickerSkeleton,
} from "@/components/currency-picker"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { Notice } from "@/components/notice"
import { Screen } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useSessionToast } from "@/components/toast"
import {
  deleteV1ConversionsByConversionId,
  getGetV1ConversionsPreviewQueryKey,
  getGetV1MeQueryKey,
  postV1Conversions,
  useGetV1ConversionsPreview,
  useGetV1FriendsByPersonIdBalance,
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import {
  conversionWriteOutcome,
  refreshConversionPreview,
} from "@/lib/conversion"
import {
  beginConversionRecovery,
  type ConversionRecoveryScope,
  clearConversionRecovery,
  readConversionRecovery,
  withConversionRecovery,
} from "@/lib/conversion-recovery"
import {
  getConversionSession,
  useConversionSession,
} from "@/lib/conversion-session"
import { describeError } from "@/lib/errors"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { getSession } from "@/session/store"
import { useSession } from "@/session/use-session"

const forgetConsumedPreview = (
  queryClient: QueryClient,
  previewPrefix: string
) => {
  queryClient.removeQueries({ queryKey: [previewPrefix] })
  void queryClient.invalidateQueries()
}

const missingRateGuidance =
  "Choose another currency or go back to keep the current balances."

const missingRate = (error: unknown) =>
  error instanceof ApiError &&
  typeof error.data === "object" &&
  error.data !== null &&
  "key" in error.data &&
  error.data.key === "invalid_currency"

type ConversionRecovery = {
  currency: string
  kind:
    | "pending"
    | "offline"
    | "unsaved"
    | "unknown"
    | "storage"
    | "choose-target"
  message: string
}

const unknownRecovery = (currency: string): ConversionRecovery => ({
  currency,
  kind: "unknown",
  message:
    "ChipIn couldn't confirm whether the conversion was saved. Check the ledger before trying again.",
})

const offlineRecovery = (currency: string): ConversionRecovery => ({
  currency,
  kind: "offline",
  message:
    "You're offline. The conversion wasn't saved. Reconnect and refresh the preview to confirm again.",
})

function ConversionPreviewSkeleton() {
  return (
    <View style={{ gap: 8 }}>
      <SkeletonText variant="heading" width={150} />
      <ConversionLegsSkeleton legs={3} />
      <SkeletonText variant="small" width="60%" />
    </View>
  )
}

export default function ConvertScreen() {
  const router = useRouter()
  const navigation = useNavigation()
  const queryClient = useQueryClient()
  const session = useSession()
  const sessionOwner = useConversionSession()
  const params = useLocalSearchParams<{ groupId?: string; personId?: string }>()
  const groupId = typeof params.groupId === "string" ? params.groupId : ""
  const personId = typeof params.personId === "string" ? params.personId : ""

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const groupQuery = useGetV1GroupsByGroupId(groupId, {
    query: { enabled: groupId !== "", subscribed },
  })
  const me = successData(meQuery.data?.data)
  const group = successData(groupQuery.data?.data)
  const recoveryScope: ConversionRecoveryScope | null =
    session.origin &&
    session.token &&
    me &&
    (groupId !== "") !== (personId !== "")
      ? [
          "conversion-recovery",
          new URL(session.origin).origin,
          me.id,
          groupId ? "group" : "direct",
          groupId || personId,
        ]
      : null
  const recoveryKey = recoveryScope
    ? [...recoveryScope, sessionOwner]
    : ["conversion-recovery", "unavailable"]
  const scopeId = recoveryScope ? JSON.stringify(recoveryKey) : null
  const activeScope = useRef<string | null>(null)
  useLayoutEffect(() => {
    activeScope.current = scopeId
    return () => {
      activeScope.current = null
    }
  }, [scopeId])

  const isCurrentAccount = () =>
    getConversionSession() === sessionOwner &&
    getSession().origin === session.origin &&
    successData(queryClient.getQueryData(getGetV1MeQueryKey())?.data)?.id ===
      me?.id
  const isCurrentScope = () =>
    activeScope.current === scopeId &&
    isCurrentAccount() &&
    navigation.isFocused()
  const isCurrentRequest = () =>
    isCurrentScope() && getSession().token === session.token

  const recoveryQuery = useQuery({
    enabled: recoveryScope !== null,
    queryKey: recoveryKey,
    queryFn: async () => {
      if (!recoveryScope) {
        return null
      }
      const target = await readConversionRecovery(recoveryScope)
      return target === null ? null : unknownRecovery(target)
    },
    retry: false,
    staleTime: "static",
  })
  const recovery = recoveryQuery.data
  const recoveryReady =
    recoveryScope !== null &&
    recoveryQuery.isSuccess &&
    !recoveryQuery.isFetching
  const setRecovery = (value: ConversionRecovery | null) => {
    if (getConversionSession() === sessionOwner) {
      queryClient.setQueryData(recoveryKey, value)
    }
  }
  const balanceOptions = {
    subscribed,
    ...(recovery ? { retry: false } : {}),
  } as const
  const friendBalanceQuery = useGetV1FriendsByPersonIdBalance(personId, {
    query: {
      ...balanceOptions,
      enabled: recoveryReady && personId !== "" && !recovery,
    },
  })
  const groupBalancesQuery = useGetV1GroupsByGroupIdBalances(
    groupId,
    undefined,
    {
      query: {
        ...balanceOptions,
        enabled: recoveryReady && groupId !== "" && !recovery,
      },
    }
  )
  const balanceQuery = personId !== "" ? friendBalanceQuery : groupBalancesQuery

  const [choice, setChoice] = useState<{
    scopeId: string | null
    currency: string
  }>()
  const [refresh, setRefresh] = useState<{
    scopeId: string | null
    pending: boolean
    error?: string
  }>()
  const refreshing = refresh?.scopeId === scopeId && refresh.pending
  const refreshError = refresh?.scopeId === scopeId ? refresh.error : undefined
  const target =
    groupId !== ""
      ? (group?.default_currency ?? "")
      : (me?.default_currency ?? "")
  const currency =
    recovery?.currency ??
    (choice?.scopeId === scopeId ? choice.currency : target)

  const friendBalance = successData(friendBalanceQuery.data?.data)
  const groupBalances = successData(groupBalancesQuery.data?.data)
  const scopeBalances: readonly MoneyBody[] =
    personId !== ""
      ? (friendBalance?.direct ?? [])
      : debtBalances(groupBalances?.debts)
  const balancesLoaded =
    balanceQuery.isSuccess && (friendBalance ?? groupBalances) !== null
  const settled = balancesLoaded && !canConvertBalances(scopeBalances)
  const alreadyInCurrency =
    balancesLoaded && balancesAlreadyInCurrency(scopeBalances, currency)
  const scope = {
    group_id: groupId === "" ? undefined : groupId,
    person_id: personId === "" ? undefined : personId,
  }
  const previewParams = { ...scope, currency }
  const previewKey = getGetV1ConversionsPreviewQueryKey(previewParams)
  const previewQuery = useGetV1ConversionsPreview(previewParams, {
    query: {
      enabled:
        recoveryReady &&
        currency !== "" &&
        balancesLoaded &&
        !settled &&
        !alreadyInCurrency &&
        !recovery,
      subscribed,
      ...(recovery ? { retry: false } : {}),
    },
  })

  const preview = successData(previewQuery.data?.data)
  const legs = preview?.legs ?? []
  const loading =
    meQuery.isLoading ||
    groupQuery.isLoading ||
    (personId !== ""
      ? friendBalanceQuery.isLoading
      : groupBalancesQuery.isLoading)
  const rateLines = preview
    ? (preview.rates ?? []).flatMap((rate) => {
        const line = conversionRateLine(rate, currency)
        return line ? [line] : []
      })
    : []
  const friend =
    personId === ""
      ? undefined
      : legs.find((leg) => leg.person.id === personId)?.person
  const friendName = friend ? displayName(friend, me?.id ?? "") : null
  const legScope: ConversionLegScope =
    personId !== ""
      ? { friendName: friendName ?? "", kind: "direct" }
      : { kind: "group", groupName: group?.name }

  const close = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)")
  }

  const showToast = useSessionToast()

  const undo = async (conversionId: string) => {
    if (!isCurrentAccount()) {
      return
    }
    try {
      await deleteV1ConversionsByConversionId(conversionId)
      if (!isCurrentAccount()) {
        return
      }
      void queryClient.invalidateQueries()
      showToast({ message: "Conversion undone." })
    } catch (caught) {
      showToast({
        message: `Could not undo the conversion. ${describeError(caught)}`,
      })
    }
  }

  const recover = async () => {
    if (
      !recoveryScope ||
      !recovery ||
      recovery.kind === "pending" ||
      !recoveryReady ||
      !isCurrentRequest()
    ) {
      return
    }
    await withConversionRecovery(recoveryScope, async () => {
      if (queryClient.getQueryData(recoveryKey) !== recovery) {
        return
      }
      if (recovery.kind === "storage") {
        await recoveryQuery.refetch()
        return
      }
      const assertCurrentRequest = () => {
        if (!isCurrentRequest()) {
          throw new Error("The conversion screen changed.")
        }
      }
      setRefresh({ scopeId, pending: true })
      try {
        const result = await refreshConversionPreview(
          currency,
          async () => {
            await queryClient.cancelQueries({
              queryKey: balanceQuery.queryKey,
              exact: true,
            })
            assertCurrentRequest()
            if (personId !== "") {
              const result = await friendBalanceQuery.refetch({
                throwOnError: true,
              })
              const fresh = successData(result.data?.data)
              if (fresh) {
                return fresh.direct ?? []
              }
            } else {
              const result = await groupBalancesQuery.refetch({
                throwOnError: true,
              })
              const fresh = successData(result.data?.data)
              if (fresh) {
                return debtBalances(fresh.debts)
              }
            }
            throw new Error("ChipIn couldn't refresh these balances.")
          },
          async () => {
            await queryClient.cancelQueries({
              queryKey: previewKey,
              exact: true,
            })
            assertCurrentRequest()
            const result = await previewQuery.refetch({ throwOnError: true })
            if (!successData(result.data?.data)) {
              throw new Error("ChipIn couldn't refresh the conversion preview.")
            }
          },
          recovery.kind === "unknown" || recovery.kind === "choose-target"
        )
        assertCurrentRequest()
        if (result === "target-unavailable" || result === "rates-unavailable") {
          setRecovery({
            currency,
            kind: "choose-target",
            message:
              result === "rates-unavailable"
                ? "Exchange rates for the selected currency are temporarily unavailable. Choose another currency and refresh the preview."
                : "The selected currency has no exchange rate. Choose another currency and refresh the preview.",
          })
          setRefresh(undefined)
          return
        }
        if (recovery.kind === "unknown" || recovery.kind === "choose-target") {
          try {
            await clearConversionRecovery(recoveryScope)
          } catch {
            throw new Error(
              "ChipIn couldn't clear the saved recovery status. Try again."
            )
          }
        }
        if (activeScope.current === scopeId && isCurrentAccount()) {
          setChoice({ scopeId, currency })
          setRefresh(undefined)
        }
        setRecovery(null)
      } catch (caught) {
        const message = describeError(
          caught,
          "ChipIn couldn't refresh the conversion preview."
        )
        if (activeScope.current === scopeId && isCurrentAccount()) {
          setRefresh({
            scopeId,
            pending: false,
            error:
              missingRate(caught) && recovery.kind !== "unknown"
                ? `${message} ${missingRateGuidance}`
                : message,
          })
        }
      }
    })
  }

  const canConfirm =
    recoveryReady &&
    balancesLoaded &&
    !settled &&
    !alreadyInCurrency &&
    preview !== null &&
    previewQuery.isSuccess &&
    !previewQuery.isFetching &&
    !recovery &&
    !refreshing

  const confirm = async () => {
    if (!recoveryScope || !canConfirm || !isCurrentRequest()) {
      return
    }
    await withConversionRecovery(recoveryScope, async () => {
      if (
        queryClient.getQueryData(recoveryKey) !== null ||
        !isCurrentRequest()
      ) {
        return
      }
      if (!onlineManager.isOnline()) {
        setRecovery(offlineRecovery(currency))
        return
      }

      setRecovery({ currency, kind: "pending", message: "" })
      try {
        const existing = await beginConversionRecovery(recoveryScope, currency)
        if (existing !== null) {
          setRecovery(unknownRecovery(existing))
          return
        }
      } catch {
        setRecovery({
          currency,
          kind: "storage",
          message:
            "The conversion wasn't sent. ChipIn couldn't save its recovery status. Try again.",
        })
        return
      }

      if (!isCurrentRequest()) {
        setRecovery(unknownRecovery(currency))
        return
      }

      const clearKnownOutcome = async (next: ConversionRecovery | null) => {
        try {
          await clearConversionRecovery(recoveryScope)
          setRecovery(next)
          return true
        } catch {
          setRecovery({
            ...unknownRecovery(currency),
            message:
              "ChipIn couldn't clear the saved recovery status. Check the ledger before trying again.",
          })
          return false
        }
      }
      if (!onlineManager.isOnline()) {
        await clearKnownOutcome(offlineRecovery(currency))
        return
      }

      const body: ConvertBody = { ...scope, currency, date: todayISO() }
      let created: ConversionResponseBody | null
      try {
        const response = await postV1Conversions(body)
        created = successData(response.data)
        if (!created?.id) {
          throw new Error("ChipIn couldn't confirm the conversion.")
        }
      } catch (caught) {
        if (conversionWriteOutcome(caught) === "unknown") {
          setRecovery(unknownRecovery(currency))
        } else {
          await clearKnownOutcome({
            currency,
            kind: "unsaved",
            message: `${describeError(caught)} The conversion wasn't saved. Refresh the preview to confirm again.`,
          })
        }
        return
      }

      const cleared = await clearKnownOutcome(null)
      if (isCurrentAccount()) {
        forgetConsumedPreview(queryClient, previewKey[0])
      }
      if (!isCurrentScope()) {
        return
      }
      if (cleared) {
        close()
      }
      showToast({
        actions: [
          { label: "Undo", onPress: () => void undo(created.id) },
          {
            label: "View conversion",
            onPress: () => {
              if (isCurrentAccount()) {
                router.push(`/conversion/${created.id}`)
              }
            },
          },
        ],
        message: conversionToastMessage(created.currency, legScope),
        persistent: true,
      })
    })
  }

  return (
    <Screen
      footer={
        <FormFooter>
          {recoveryQuery.isError ? (
            <Button
              label="Retry recovery check"
              loading={recoveryQuery.isFetching}
              onPress={() => void recoveryQuery.refetch()}
            />
          ) : recovery && recovery.kind !== "pending" ? (
            <>
              <Button
                label={
                  recovery.kind === "unknown"
                    ? "I checked the ledger"
                    : recovery.kind === "storage"
                      ? "Retry recovery check"
                      : "Refresh preview"
                }
                loading={refreshing || recoveryQuery.isFetching}
                onPress={() => void recover()}
              />
              {recovery.kind === "unknown" ||
              recovery.kind === "choose-target" ? (
                <Button label="Close" onPress={close} variant="ghost" />
              ) : null}
            </>
          ) : (
            <Button
              disabled={!canConfirm}
              label={
                currency === "" ? "Convert balances" : `Convert to ${currency}`
              }
              loading={recovery?.kind === "pending"}
              onPress={() => void confirm()}
            />
          )}
        </FormFooter>
      }
    >
      <ScreenHeader
        onBack={close}
        title={
          currency === ""
            ? "Convert balances"
            : `Convert balances to ${currency}`
        }
      />

      {loading ? (
        <>
          <CurrencyPickerSkeleton />
          <ConversionPreviewSkeleton />
        </>
      ) : (
        <CurrencyPicker
          disabled={
            !recoveryReady ||
            recovery?.kind === "storage" ||
            recovery?.kind === "unknown" ||
            recovery?.kind === "pending" ||
            refreshing
          }
          label="Convert to"
          onChange={(code) => {
            if (
              !isCurrentRequest() ||
              queryClient.getQueryData(recoveryKey) !== recovery
            ) {
              return
            }
            setChoice({ scopeId, currency: code })
            setRefresh(undefined)
            if (recovery) {
              setRecovery({
                ...recovery,
                currency: code,
                message:
                  recovery.kind === "choose-target"
                    ? "Refresh the preview for the selected currency to confirm again."
                    : recovery.message,
              })
            }
          }}
          value={currency}
        />
      )}

      {recoveryQuery.isError ? (
        <Notice
          message="ChipIn couldn't check for a pending conversion. Try again before converting."
          tone="error"
        />
      ) : null}
      {recovery?.message ? (
        <Notice message={recovery.message} tone="error" />
      ) : null}
      {refreshError && recovery ? (
        <Notice message={refreshError} tone="error" />
      ) : null}

      {!recovery && balanceQuery.error ? (
        <Notice
          message={describeError(balanceQuery.error)}
          onRetry={() => void balanceQuery.refetch()}
          tone="error"
        />
      ) : null}
      {!recovery && settled ? (
        <Notice
          message="There are no outstanding balances to convert."
          tone="info"
        />
      ) : null}
      {!recovery && alreadyInCurrency ? (
        <Notice
          message={conversionAlreadyInCurrencyNotice(currency)}
          tone="info"
        />
      ) : null}

      {!recovery && previewQuery.isLoading && !loading ? (
        <ConversionPreviewSkeleton />
      ) : null}

      {!recovery && previewQuery.error && !alreadyInCurrency && !settled ? (
        <View style={{ gap: 8 }}>
          <Notice
            message={describeError(previewQuery.error)}
            onRetry={
              isRetryableError(previewQuery.error)
                ? () => void previewQuery.refetch()
                : undefined
            }
            retryLabel="Retry"
            tone="error"
          />
          {missingRate(previewQuery.error) ? (
            <AppText tone="muted" variant="small">
              {missingRateGuidance}
            </AppText>
          ) : null}
        </View>
      ) : null}

      {preview &&
      recoveryReady &&
      !recovery &&
      !alreadyInCurrency &&
      !settled &&
      !previewQuery.isError ? (
        <View style={{ gap: 12 }}>
          <AppText variant="heading">
            {legScope.kind === "group"
              ? `After converting, outstanding group balances will be in ${preview.currency}.`
              : conversionHeading(legScope, preview.currency)}
          </AppText>
          <Notice message={conversionPreviewNote} tone="info" />
          <ConversionLegs legs={legs} meId={me?.id ?? ""} scope={legScope} />
          {rateLines.map((line) => (
            <AppText key={line} tone="muted" variant="small">
              {line}
            </AppText>
          ))}
        </View>
      ) : null}
    </Screen>
  )
}
