import {
  balancesAlreadyInCurrency,
  type ConversionLegScope,
  conversionAlreadyInCurrencyNotice,
  conversionHeading,
  conversionPreviewNote,
  conversionRateLine,
  conversionToastMessage,
} from "@chipin/core/conversion"
import { todayISO } from "@chipin/core/date"
import { isRetryableError } from "@chipin/core/errors"
import type { ConvertBody, MoneyBody } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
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
import { useToast } from "@/components/toast"
import {
  getGetV1ConversionsPreviewQueryKey,
  useDeleteV1ConversionsByConversionId,
  useGetV1ConversionsPreview,
  useGetV1FriendsByPersonIdBalance,
  useGetV1GroupsByGroupId,
  useGetV1GroupsByGroupIdBalances,
  useGetV1Me,
  usePostV1Conversions,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

const forgetConsumedPreview = (
  queryClient: QueryClient,
  previewPrefix: string
) => {
  queryClient.removeQueries({ queryKey: [previewPrefix] })
  void queryClient.invalidateQueries()
}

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
  const queryClient = useQueryClient()
  const params = useLocalSearchParams<{ groupId?: string; personId?: string }>()
  const groupId = typeof params.groupId === "string" ? params.groupId : ""
  const personId = typeof params.personId === "string" ? params.personId : ""

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const groupQuery = useGetV1GroupsByGroupId(groupId, {
    query: { subscribed },
  })
  const friendBalanceQuery = useGetV1FriendsByPersonIdBalance(personId, {
    query: { enabled: personId !== "", subscribed },
  })
  const groupBalancesQuery = useGetV1GroupsByGroupIdBalances(
    groupId,
    undefined,
    { query: { enabled: groupId !== "", subscribed } }
  )
  const create = usePostV1Conversions()
  const remove = useDeleteV1ConversionsByConversionId()

  const [chosen, setChosen] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const me = successData(meQuery.data?.data)
  const group = successData(groupQuery.data?.data)
  const target =
    groupId !== ""
      ? (group?.default_currency ?? "")
      : (me?.default_currency ?? "")
  const currency = chosen ?? target

  const friendBalance = successData(friendBalanceQuery.data?.data)
  const groupBalances = successData(groupBalancesQuery.data?.data)
  const scopeBalances: readonly MoneyBody[] =
    personId !== ""
      ? (friendBalance?.direct ?? [])
      : (groupBalances?.members ?? []).flatMap(
          (member) => member.balances ?? []
        )
  const balancesLoaded =
    personId !== ""
      ? friendBalanceQuery.data !== undefined || friendBalanceQuery.isError
      : groupId !== ""
        ? groupBalancesQuery.data !== undefined || groupBalancesQuery.isError
        : false
  const alreadyInCurrency =
    balancesLoaded && balancesAlreadyInCurrency(scopeBalances, currency)

  const previewQuery = useGetV1ConversionsPreview(
    {
      currency,
      group_id: groupId === "" ? undefined : groupId,
      person_id: personId === "" ? undefined : personId,
    },
    {
      query: {
        enabled: currency !== "" && balancesLoaded && !alreadyInCurrency,
        subscribed,
      },
    }
  )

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
      : { kind: "group" }

  const close = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)")
  }

  const toast = useToast()

  const undo = async (conversionId: string) => {
    try {
      await remove.mutateAsync({ conversionId })
      void queryClient.invalidateQueries()
      toast.show({ message: "Conversion undone." })
    } catch (caught) {
      toast.show({
        message: `Could not undo the conversion. ${describeError(caught)}`,
      })
    }
  }

  const confirm = async () => {
    setFailure(null)
    const body: ConvertBody = {
      currency,
      date: todayISO(),
      ...(groupId === "" ? {} : { group_id: groupId }),
      ...(personId === "" ? {} : { person_id: personId }),
    }

    try {
      const response = await create.mutateAsync({ data: body })
      const created = successData(response.data)
      close()
      const previewPrefix = getGetV1ConversionsPreviewQueryKey({
        currency,
        group_id: groupId === "" ? undefined : groupId,
        person_id: personId === "" ? undefined : personId,
      })[0]
      forgetConsumedPreview(queryClient, previewPrefix)
      toast.show({
        actions: created
          ? [
              {
                label: "Undo",
                onPress: () => void undo(created.id),
              },
              {
                label: "View",
                onPress: () => router.push(`/conversion/${created.id}`),
              },
            ]
          : undefined,
        message: conversionToastMessage(created?.currency ?? currency),
      })
    } catch (caught) {
      setFailure(describeError(caught))
    }
  }

  return (
    <Screen
      footer={
        <FormFooter>
          {failure ? <Notice message={failure} tone="error" /> : null}
          <Button
            disabled={
              alreadyInCurrency ||
              !balancesLoaded ||
              preview === null ||
              legs.length === 0 ||
              !previewQuery.isSuccess ||
              previewQuery.isFetching
            }
            label={
              currency === "" ? "Convert balances" : `Convert to ${currency}`
            }
            loading={create.isPending}
            onPress={() => void confirm()}
          />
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
          disabled={create.isPending}
          label="Convert to"
          onChange={(code) => {
            setChosen(code)
            setFailure(null)
          }}
          value={currency}
        />
      )}

      {alreadyInCurrency ? (
        <Notice
          message={conversionAlreadyInCurrencyNotice(currency)}
          tone="info"
        />
      ) : null}

      {previewQuery.isLoading && !loading ? (
        <ConversionPreviewSkeleton />
      ) : null}

      {previewQuery.error ? (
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
      ) : null}

      {preview && !alreadyInCurrency && !previewQuery.isError ? (
        <View style={{ gap: 12 }}>
          <AppText variant="heading">
            {conversionHeading(legScope, preview.currency)}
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
