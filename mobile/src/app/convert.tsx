import { conversionPreviewNote } from "@chipin/core/conversion"
import { todayISO } from "@chipin/core/date"
import type { ConvertBody } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { Alert, View } from "react-native"
import { Button } from "@/components/button"
import {
  ConversionLegs,
  ConversionLegsSkeleton,
} from "@/components/conversion/conversion-legs"
import {
  CurrencyPicker,
  CurrencyPickerSkeleton,
} from "@/components/currency-picker"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  useDeleteV1ConversionsByConversionId,
  useGetV1ConversionsPreview,
  useGetV1GroupsByGroupId,
  useGetV1Me,
  usePostV1Conversions,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { ratesNote } from "@/lib/conversion"
import { describeError } from "@/lib/errors"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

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

  const previewQuery = useGetV1ConversionsPreview(
    {
      currency,
      group_id: groupId === "" ? undefined : groupId,
      person_id: personId === "" ? undefined : personId,
    },
    { query: { enabled: currency !== "", subscribed } }
  )

  const preview = successData(previewQuery.data?.data)
  const legs = preview?.legs ?? []
  const loading = meQuery.isLoading || groupQuery.isLoading

  const close = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)")
  }

  const undo = async (conversionId: string) => {
    try {
      await remove.mutateAsync({ conversionId })
      await queryClient.invalidateQueries()
    } catch (caught) {
      Alert.alert("Could not undo the conversion", describeError(caught))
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
      await queryClient.invalidateQueries()
      close()
      Alert.alert(
        `Balances are in ${currency}`,
        `Every balance in this ${groupId === "" ? "friendship" : "group"} now reads in ${currency}.`,
        [
          ...(created
            ? [
                {
                  text: "Undo",
                  onPress: () => void undo(created.id),
                },
              ]
            : []),
          { style: "cancel" as const, text: "Done" },
        ]
      )
    } catch (caught) {
      setFailure(describeError(caught))
    }
  }

  return (
    <Screen>
      <ScreenHeader onBack={close} title="Convert balances" />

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

      {previewQuery.isLoading && !loading ? (
        <ConversionPreviewSkeleton />
      ) : null}

      {previewQuery.error ? (
        <AppText tone="owe" variant="small">
          {describeError(previewQuery.error)}
        </AppText>
      ) : null}

      {preview ? (
        <View style={{ gap: 8 }}>
          <AppText variant="heading">After converting</AppText>
          <AppText tone="muted" variant="small">
            {conversionPreviewNote}
          </AppText>
          <ConversionLegs legs={legs} meId={me?.id ?? ""} />
          <AppText tone="muted" variant="small">
            {ratesNote(preview.currency, preview.rates_date)}
          </AppText>
        </View>
      ) : null}

      {failure ? (
        <AppText tone="owe" variant="small">
          {failure}
        </AppText>
      ) : null}

      <Button
        disabled={preview === null || legs.length === 0}
        label={`Convert to ${currency}`}
        loading={create.isPending}
        onPress={() => void confirm()}
      />
    </Screen>
  )
}
