import {
  type ConversionLegScope,
  conversionUndoDescription,
} from "@chipin/core/conversion"
import { displayName } from "@chipin/core/person"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import {
  ConversionLegs,
  ConversionLegsSkeleton,
} from "@/components/conversion/conversion-legs"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { DeletedBanner } from "@/components/expense-detail/deleted-banner"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useConversionToast } from "@/components/toast"
import {
  deleteV1ConversionsByConversionId,
  postV1ConversionsByConversionIdRestore,
  useGetV1ConversionsByConversionId,
  useGetV1GroupsByGroupId,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { conversionTitle, ratesLabel } from "@/lib/conversion"
import {
  getConversionSession,
  useConversionSession,
} from "@/lib/conversion-session"
import { formatShortDate, formatTime } from "@/lib/date"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

type ConversionAction = { id: string; owner: number }

function ConversionDetailSkeleton() {
  return (
    <>
      <View style={{ gap: 8 }}>
        <ConversionLegsSkeleton />
        <SkeletonText variant="small" width="60%" />
      </View>
      <SkeletonText variant="caption" width="75%" />
      <ButtonSkeleton />
    </>
  )
}

export function ConversionDetailLoading({ onBack }: { onBack: () => void }) {
  return (
    <>
      <ScreenHeader onBack={onBack} subtitleLoading title="Conversion" />
      <ConversionDetailSkeleton />
    </>
  )
}

export function ConversionDetail({ conversionId }: { conversionId: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const sessionOwner = useConversionSession()
  const showToast = useConversionToast()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const conversionQuery = useGetV1ConversionsByConversionId(conversionId, {
    query: { subscribed },
  })
  const conversion = successData(conversionQuery.data?.data)
  const groupQuery = useGetV1GroupsByGroupId(conversion?.group_id ?? "", {
    query: { subscribed },
  })
  const group = successData(groupQuery.data?.data)
  const remove = useMutation({
    mutationFn: async ({ id, owner }: ConversionAction) => {
      if (getConversionSession() === owner) {
        await deleteV1ConversionsByConversionId(id)
      }
    },
  })
  const restore = useMutation({
    mutationFn: async ({ id, owner }: ConversionAction) => {
      if (getConversionSession() === owner) {
        await postV1ConversionsByConversionIdRestore(id)
      }
    },
  })
  const [undoOpen, setUndoOpen] = useState(false)

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const legs = conversion?.legs ?? []
  const deleted = conversion !== null && conversion.deleted_at !== null
  const other = meId
    ? legs.find((leg) => leg.person.id !== meId)?.person
    : undefined
  const legScope: ConversionLegScope =
    conversion?.scope === "direct"
      ? { kind: "direct", friendName: other ? displayName(other, meId) : "" }
      : { kind: "group", groupName: group?.name }
  const scope =
    legScope.kind === "direct"
      ? legScope.friendName
        ? `Direct with ${legScope.friendName}`
        : "Direct balance"
      : group?.name

  const close = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)")
  }

  const refresh = usePullToRefresh([conversionQuery.refetch, meQuery.refetch])

  const undo = async () => {
    if (getConversionSession() !== sessionOwner) {
      return
    }
    try {
      await remove.mutateAsync({ id: conversionId, owner: sessionOwner })
      if (getConversionSession() === sessionOwner) {
        await queryClient.invalidateQueries()
      }
    } catch (caught) {
      showToast({
        message: `Could not undo the conversion. ${describeError(caught)}`,
      })
    }
  }

  const confirmUndo = () => {
    setUndoOpen(true)
  }

  const bringBack = async () => {
    if (getConversionSession() !== sessionOwner) {
      return
    }
    try {
      await restore.mutateAsync({ id: conversionId, owner: sessionOwner })
      if (getConversionSession() === sessionOwner) {
        await queryClient.invalidateQueries()
      }
    } catch (caught) {
      showToast({
        message: `Could not restore the conversion. ${describeError(caught)}`,
      })
    }
  }

  return (
    <Screen refresh={refresh}>
      {conversionQuery.isLoading ? (
        <ConversionDetailLoading onBack={close} />
      ) : (
        <>
          <ScreenHeader
            onBack={close}
            right={
              deleted ? (
                <AppText tone="owe" variant="small">
                  Undone
                </AppText>
              ) : undefined
            }
            subtitle={scope}
            title={
              conversion ? conversionTitle(conversion.currency) : "Conversion"
            }
          />

          {conversionQuery.error ? (
            <ErrorNotice
              message={describeError(conversionQuery.error)}
              onRetry={refresh.retry}
            />
          ) : null}

          {!conversion && !conversionQuery.error ? (
            <EmptyState
              actionLabel="Go back"
              body="It may have been removed, or you no longer have access."
              onAction={close}
              title="Conversion not found"
            />
          ) : null}

          {conversion ? (
            <>
              <View style={{ gap: 8 }}>
                <ConversionLegs
                  detail
                  legs={legs}
                  meId={meId}
                  scope={legScope}
                />
                <AppText tone="muted" variant="small">
                  {ratesLabel(conversion.rates_date)}
                </AppText>
              </View>

              <AppText tone="muted" variant="small">
                {displayName(conversion.created_by, meId, "Someone")} converted
                on {formatShortDate(conversion.created_at)} at{" "}
                {formatTime(conversion.created_at)}
              </AppText>

              {deleted ? (
                <DeletedBanner
                  message="This conversion was undone."
                  onRestore={() => void bringBack()}
                  restoring={restore.isPending}
                />
              ) : (
                <Button
                  label="Undo conversion"
                  loading={remove.isPending}
                  onPress={confirmUndo}
                  variant="destructive"
                />
              )}
            </>
          ) : null}
        </>
      )}
      <ConfirmSheet
        cancelLabel="Keep it"
        confirmLabel="Undo"
        destructive
        message={conversionUndoDescription(legScope)}
        onCancel={() => setUndoOpen(false)}
        onConfirm={() => void undo()}
        title={
          legScope.kind === "direct"
            ? "Undo this direct balance conversion?"
            : "Undo this group conversion?"
        }
        visible={undoOpen}
      />
    </Screen>
  )
}
