import type { Person } from "@chipin/core/generated/model"
import {
  absoluteGroupInviteUrl,
  invitePersonId,
  NEW_INVITE_MEMBER,
} from "@chipin/core/group-invite"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Button, ButtonSkeleton } from "@/components/button"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import {
  GroupKindIcon,
  GroupKindIconSkeleton,
} from "@/components/groups/group-kind-icon"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  useGetV1Groups,
  useGetV1InvitesByToken,
  useGetV1Me,
  usePostV1InvitesByTokenAccept,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError, isNotFoundError } from "@/lib/errors"
import { inFirstRun, inviteReached } from "@/lib/onboarding"
import { pluralize } from "@/lib/plural"
import { serverHost } from "@/lib/server-url"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { askPushPermission } from "@/notifications/push-devices"
import { clearPendingInvite } from "@/session/store"
import { useSession } from "@/session/use-session"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const CLAIM_OPTION_FRAME: ViewStyle = {
  alignItems: "center",
  borderRadius: radii.control,
  borderWidth: 1,
  flexDirection: "row",
  gap: 10,
  minHeight: 60,
  paddingHorizontal: 12,
  paddingVertical: 10,
}
const CLAIM_RADIO_SIZE = 20
const CLAIM_AVATAR_SIZE = 30
const CLAIM_SKELETON_ROWS = [0, 1] as const

const ClaimOption = ({
  active,
  description,
  icon = false,
  label,
  onPress,
  person,
}: {
  active: boolean
  description: string
  icon?: boolean
  label: string
  onPress: () => void
  person?: Person
}) => {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      onPress={onPress}
      style={({ pressed }) => ({
        ...CLAIM_OPTION_FRAME,
        backgroundColor: active ? colors.accentSoft : colors.card,
        borderColor: active ? colors.accent : colors.border,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Ionicons
        color={active ? colors.accent : colors.muted}
        name={active ? "radio-button-on" : "radio-button-off"}
        size={CLAIM_RADIO_SIZE}
      />
      {person ? (
        <Avatar
          id={person.id}
          isPlaceholder
          name={person.name}
          size={CLAIM_AVATAR_SIZE}
        />
      ) : icon ? (
        <View
          style={{
            alignItems: "center",
            borderColor: colors.border,
            borderRadius: CLAIM_AVATAR_SIZE / 2,
            borderStyle: "dashed",
            borderWidth: 1,
            height: CLAIM_AVATAR_SIZE,
            justifyContent: "center",
            width: CLAIM_AVATAR_SIZE,
          }}
        >
          <Ionicons color={colors.muted} name="person-add" size={14} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <AppText numberOfLines={1} variant="small">
          {label}
        </AppText>
        <AppText numberOfLines={1} tone="muted" variant="caption">
          {description}
        </AppText>
      </View>
    </Pressable>
  )
}

const ClaimOptionSkeleton = () => {
  const { colors } = useTheme()

  return (
    <View
      style={{
        ...CLAIM_OPTION_FRAME,
        backgroundColor: colors.card,
        borderColor: colors.border,
      }}
    >
      <SkeletonCircle size={CLAIM_RADIO_SIZE} />
      <SkeletonCircle size={CLAIM_AVATAR_SIZE} />
      <View style={{ flex: 1 }}>
        <SkeletonText variant="small" width="45%" />
        <SkeletonText variant="caption" width="65%" />
      </View>
    </View>
  )
}

export default function JoinTokenScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const params = useLocalSearchParams<{
    pasted?: string
    token: string | string[]
  }>()
  const token = Array.isArray(params.token)
    ? (params.token[0] ?? "")
    : (params.token ?? "")

  const subscribed = useScreenSubscribed()
  const inviteQuery = useGetV1InvitesByToken(token, {
    query: { enabled: token.length > 0, retry: false, subscribed },
  })
  const groupsQuery = useGetV1Groups({}, { query: { subscribed } })
  const meQuery = useGetV1Me({ query: { subscribed } })
  const accept = usePostV1InvitesByTokenAccept()
  const session = useSession()

  const editInvite = () => {
    const path = `/join/${token}`
    router.replace({
      params: {
        pasted:
          params.pasted ??
          (session.origin
            ? absoluteGroupInviteUrl(path, session.origin)
            : path),
      },
      pathname: "/join",
    })
  }

  useEffect(() => {
    if (inviteReached(session.pendingInvite, token)) {
      void clearPendingInvite()
    }
  }, [session.pendingInvite, token])

  const leave = () => {
    if (params.pasted) {
      editInvite()
      return
    }
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/groups")
  }

  const [selection, setSelection] = useState<{
    token: string
    id: string
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)

  const invite = successData(inviteQuery.data?.data)
  const group = invite?.group ?? null
  const claimable = invite?.claimable ?? []
  const myGroups = successData(groupsQuery.data?.data)?.groups ?? []
  const me = successData(meQuery.data?.data)
  const claimPersonId = invitePersonId(
    claimable,
    selection?.token === token ? selection.id : null,
    me?.name ?? null
  )
  const selectedPerson = claimable.find((person) => person.id === claimPersonId)
  const select = (id: string) => setSelection({ id, token })
  const firstRun = inFirstRun(me, session.onboardingDone)
  const alreadyMember = group
    ? myGroups.some((entry) => entry.id === group.id)
    : false

  const join = async () => {
    if (claimPersonId === null || joining) {
      return
    }
    setError(null)
    setJoining(true)
    try {
      const response = await accept.mutateAsync({
        data:
          claimPersonId === NEW_INVITE_MEMBER
            ? {}
            : { claim_person_id: claimPersonId },
        token,
      })
      if (response.status !== 200) {
        throw new Error("Could not join this group.")
      }

      void queryClient.invalidateQueries()
      router.replace({
        params: { id: response.data.id, joined: "1" },
        pathname: "/group/[id]",
      })
      if (!firstRun) {
        void askPushPermission()
      }
    } catch (joinError) {
      setError(describeError(joinError))
    } finally {
      setJoining(false)
    }
  }

  const signedInAs = me?.email ?? me?.name ?? "your ChipIn account"
  const isLoading =
    inviteQuery.isLoading || groupsQuery.isLoading || meQuery.isLoading
  const notFound =
    inviteQuery.data?.status === 404 || isNotFoundError(inviteQuery.error)
  const loadError = inviteQuery.error && !notFound ? inviteQuery.error : null

  return (
    <Screen>
      <ScreenHeader onBack={leave} title="Join a group" />

      {isLoading && !notFound && !loadError ? (
        <>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
            <GroupKindIconSkeleton size="lg" />
            <View style={{ flex: 1 }}>
              <SkeletonText variant="title" width="70%" />
              <SkeletonText variant="small" width="40%" />
            </View>
          </View>
          <View style={{ gap: 12 }}>
            <View style={{ gap: 8 }}>
              <SkeletonText variant="body" width="60%" />
              <SkeletonText variant="small" width="85%" />
              {CLAIM_SKELETON_ROWS.map((row) => (
                <ClaimOptionSkeleton key={`claim-skeleton-${row}`} />
              ))}
            </View>
            <ButtonSkeleton />
          </View>
        </>
      ) : null}

      {notFound ? (
        <EmptyState
          actionLabel="Edit invite link"
          body="The link may have been rotated, or the group was deleted. Ask for a fresh invite link."
          onAction={editInvite}
          title="This invite link is not valid."
        />
      ) : null}

      {loadError ? (
        <>
          <ErrorNotice
            message={describeError(
              loadError,
              "That invite link could not be opened."
            )}
            onRetry={() => void inviteQuery.refetch()}
          />
          <Button
            label="Edit invite link"
            onPress={editInvite}
            variant="secondary"
          />
        </>
      ) : null}

      {!isLoading && group ? (
        <>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
            <GroupKindIcon kind={group.kind} size="lg" />
            <View style={{ flex: 1 }}>
              <AppText numberOfLines={2} variant="title">
                Join {group.name}
              </AppText>
              <AppText tone="muted" variant="small">
                {pluralize(group.member_count, "person", "people")}
                {session.origin ? ` · ${serverHost(session.origin)}` : ""}
              </AppText>
            </View>
          </View>

          {alreadyMember ? (
            <View style={{ gap: 8 }}>
              <AppText variant="body">
                You are already a member of {group.name}.
              </AppText>
              <AppText tone="muted" variant="small">
                You do not need to accept this invite again.
              </AppText>
              <Button
                label={`Open ${group.name}`}
                onPress={() => router.replace(`/group/${group.id}`)}
              />
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              {claimable.length > 0 ? (
                <View style={{ gap: 8 }}>
                  <AppText variant="body">Are you one of these people?</AppText>
                  <AppText tone="muted" variant="small">
                    Claiming keeps their expenses and balances.
                  </AppText>
                  {claimable.map((person) => (
                    <ClaimOption
                      active={claimPersonId === person.id}
                      description={person.email ?? "Placeholder in this group"}
                      key={person.id}
                      label={`I am ${person.name}`}
                      onPress={() => select(person.id)}
                      person={person}
                    />
                  ))}
                  <ClaimOption
                    active={claimPersonId === NEW_INVITE_MEMBER}
                    description={`Join as ${signedInAs}`}
                    icon
                    label="No, I'm new"
                    onPress={() => select(NEW_INVITE_MEMBER)}
                  />
                </View>
              ) : (
                <AppText tone="muted" variant="small">
                  You will join as {signedInAs}.
                </AppText>
              )}

              {error ? (
                <AppText tone="owe" variant="small">
                  {error}
                </AppText>
              ) : null}

              <Button
                disabled={joining || claimPersonId === null}
                label={
                  joining
                    ? "Joining…"
                    : selectedPerson
                      ? `Join as ${selectedPerson.name}`
                      : `Join ${group.name}`
                }
                onPress={() => void join()}
              />
            </View>
          )}
        </>
      ) : null}
    </Screen>
  )
}
