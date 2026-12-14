import type { Person } from "@chipin/core/generated/model"
import {
  INVITE_CLAIM_INFO_TITLE,
  INVITE_CLAIM_TITLE,
  INVITE_MATCH_BADGE,
  INVITE_NEW_PERSON_LABEL,
  INVITE_PLACEHOLDER_DESCRIPTION,
  inviteChoice,
  inviteClaimBody,
  inviteClaimInfoBody,
  inviteJoinedMessage,
  inviteJoinLabel,
  inviteNewPersonDescription,
  NEW_INVITE_MEMBER,
} from "@chipin/core/group-invite"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import {
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import type { ViewStyle } from "react-native"
import { BackHandler, Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Button, ButtonSkeleton } from "@/components/button"
import { Divider } from "@/components/divider"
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
import { useToast } from "@/components/toast"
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
  badge = false,
  description,
  icon = false,
  label,
  onPress,
  person,
}: {
  active: boolean
  badge?: boolean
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
        <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
          <AppText numberOfLines={1} style={{ flexShrink: 1 }} variant="small">
            {label}
          </AppText>
          {badge ? (
            <View
              style={{
                backgroundColor: colors.accentSoft,
                borderRadius: radii.pill,
                paddingHorizontal: 8,
                paddingVertical: 2,
              }}
            >
              <AppText tone="accent" variant="caption">
                {INVITE_MATCH_BADGE}
              </AppText>
            </View>
          ) : null}
        </View>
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
        borderRadius: radii.control,
        borderWidth: 1,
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

/** Expo Router anchors join/index under join/[token] on a cold deep link, so that predecessor was synthesized by the router, not opened by the person. */
const isColdInviteStack = (routes: readonly { name: string }[]): boolean =>
  routes[routes.length - 2]?.name === "join/index"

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

  const { colors } = useTheme()
  const toast = useToast()
  const subscribed = useScreenSubscribed()
  const inviteQuery = useGetV1InvitesByToken(token, {
    query: { enabled: token.length > 0, retry: false, subscribed },
  })
  const groupsQuery = useGetV1Groups(
    { include_archived: true },
    { query: { subscribed } }
  )
  const meQuery = useGetV1Me({ query: { subscribed } })
  const accept = usePostV1InvitesByTokenAccept()
  const session = useSession()

  const navigation = useNavigation()
  const [pastedDraft] = useState<string | null>(
    () =>
      params.pasted ??
      (inviteReached(session.pendingInvite?.token ?? null, token)
        ? (session.pendingInvite?.pasted ?? null)
        : null)
  )
  const pastedText = pastedDraft
  const editInvite = () => {
    if (pastedText === null) {
      return
    }
    router.replace({
      params: { pasted: pastedText },
      pathname: "/join",
    })
  }

  useEffect(() => {
    if (inviteReached(session.pendingInvite?.token ?? null, token)) {
      void clearPendingInvite()
    }
  }, [session.pendingInvite, token])

  const leave = () => {
    if (pastedText) {
      editInvite()
      return
    }
    const routes = navigation.getState()?.routes ?? []
    if (isColdInviteStack(routes)) {
      router.dismissTo("/(tabs)")
      return
    }
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/groups")
  }

  const leaveRef = useRef(leave)
  leaveRef.current = leave

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          leaveRef.current()
          return true
        }
      )
      return () => subscription.remove()
    }, [])
  )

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
  const { choice, matchedPersonId } = inviteChoice(
    claimable,
    selection?.token === token ? selection.id : null,
    me?.name ?? null
  )
  const selectedPerson = choice.kind === "claim" ? choice.person : null
  const select = (id: string) => setSelection({ id, token })
  const firstRun = inFirstRun(me, session.onboardingDone)
  const alreadyMember = group
    ? myGroups.some((entry) => entry.id === group.id)
    : false
  const claimLayout = claimable.length > 0 && !alreadyMember

  const join = async () => {
    if (choice.kind === "pending" || joining) {
      return
    }
    setError(null)
    setJoining(true)
    try {
      const response = await accept.mutateAsync({
        data:
          choice.kind === "claim" ? { claim_person_id: choice.person.id } : {},
        token,
      })
      if (response.status !== 200) {
        throw new Error("Could not join this group.")
      }

      void queryClient.invalidateQueries()
      toast.show({
        check: true,
        message: inviteJoinedMessage(
          response.data.name,
          selectedPerson?.name ?? null
        ),
      })
      router.replace(`/group/${response.data.id}`)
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
      <ScreenHeader
        onBack={leave}
        title={claimLayout ? INVITE_CLAIM_TITLE : "Join a group"}
      />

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
          actionLabel={pastedText ? "Edit invite link" : "Go to your groups"}
          body="The link may have been rotated, or the group was deleted. Ask for a fresh invite link."
          onAction={
            pastedText ? editInvite : () => router.replace("/(tabs)/groups")
          }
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
          {pastedText ? (
            <Button
              label="Edit invite link"
              onPress={editInvite}
              variant="secondary"
            />
          ) : null}
        </>
      ) : null}

      {!isLoading && group ? (
        <>
          {claimLayout ? (
            <>
              <AppText tone="muted" variant="small">
                {inviteClaimBody(group.name)}
              </AppText>
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderRadius: radii.card,
                  borderWidth: 1,
                  flexDirection: "row",
                  gap: 12,
                  padding: 12,
                }}
              >
                <GroupKindIcon kind={group.kind} size="lg" />
                <View style={{ flex: 1 }}>
                  <AppText numberOfLines={1} variant="heading">
                    {group.name}
                  </AppText>
                  <AppText tone="muted" variant="small">
                    {pluralize(group.member_count, "person", "people")}
                    {session.origin ? ` · ${serverHost(session.origin)}` : ""}
                  </AppText>
                </View>
              </View>
            </>
          ) : (
            <View
              style={{ alignItems: "center", flexDirection: "row", gap: 12 }}
            >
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
          )}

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
              {claimLayout ? (
                <View style={{ gap: 12 }}>
                  <View
                    style={{
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderRadius: radii.card,
                      borderWidth: 1,
                      overflow: "hidden",
                    }}
                  >
                    {claimable.map((person) => (
                      <View key={person.id}>
                        <ClaimOption
                          active={selectedPerson?.id === person.id}
                          badge={matchedPersonId === person.id}
                          description={
                            person.email ?? INVITE_PLACEHOLDER_DESCRIPTION
                          }
                          label={person.name}
                          onPress={() => select(person.id)}
                          person={person}
                        />
                        <Divider />
                      </View>
                    ))}
                    <ClaimOption
                      active={choice.kind === "new" && claimable.length > 0}
                      description={inviteNewPersonDescription(signedInAs)}
                      icon
                      label={INVITE_NEW_PERSON_LABEL}
                      onPress={() => select(NEW_INVITE_MEMBER)}
                    />
                  </View>
                  {selectedPerson ? (
                    <View
                      style={{
                        backgroundColor: colors.accentSoft,
                        borderRadius: radii.control,
                        gap: 4,
                        padding: 12,
                      }}
                    >
                      <AppText variant="small">
                        {INVITE_CLAIM_INFO_TITLE}
                      </AppText>
                      <AppText tone="muted" variant="small">
                        {inviteClaimInfoBody(selectedPerson.name)}
                      </AppText>
                    </View>
                  ) : null}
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
                disabled={joining || choice.kind === "pending"}
                label={
                  joining ? "Joining…" : inviteJoinLabel(choice, group.name)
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
