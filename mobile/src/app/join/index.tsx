import * as Clipboard from "expo-clipboard"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { FormFooter } from "@/components/form-footer"
import { GroupKindIcon } from "@/components/groups/group-kind-icon"
import { useDebouncedValue } from "@/components/groups/use-debounced-value"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { Screen } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { useGetV1InvitesByToken } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError, isNotFoundError } from "@/lib/errors"
import {
  decideInviteLink,
  inviteServerHref,
  pastedInvite,
} from "@/lib/invite-server"
import { serverHost } from "@/lib/server-url"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { undismissInviteLink } from "@/session/store"
import { useSession } from "@/session/use-session"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export default function JoinGroupScreen() {
  const router = useRouter()
  const { pasted } = useLocalSearchParams<{ pasted?: string }>()
  const session = useSession()
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const [value, setValue] = useState(pasted ?? "")
  const [pasteError, setPasteError] = useState<string | null>(null)
  const debouncedValue = useDebouncedValue(value, 300)
  const invite = pastedInvite(value)
  const debouncedInvite = pastedInvite(debouncedValue)
  const typed = value.trim().length > 0
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardHeight)

  const target = invite?.origin
    ? { origin: invite.origin, token: invite.token }
    : null
  const decision = target !== null ? decideInviteLink(target, session) : null
  const anotherServer = decision?.kind === "confirm"
  const signedInSameServer =
    invite !== null &&
    !anotherServer &&
    session.origin !== null &&
    session.token !== null
  const inviteOrigin = invite?.origin ?? session.origin
  const inviteHost = inviteOrigin ? serverHost(inviteOrigin) : ""

  const debouncedTarget = debouncedInvite?.origin
    ? { origin: debouncedInvite.origin, token: debouncedInvite.token }
    : null
  const debouncedAnotherServer =
    debouncedTarget !== null &&
    decideInviteLink(debouncedTarget, session).kind === "confirm"

  const inviteQuery = useGetV1InvitesByToken(debouncedInvite?.token ?? "", {
    query: {
      enabled:
        debouncedInvite !== null &&
        !debouncedAnotherServer &&
        session.origin !== null &&
        session.token !== null,
      retry: false,
      subscribed,
    },
  })
  const sameInvite =
    invite !== null &&
    debouncedInvite !== null &&
    debouncedInvite.origin === invite.origin &&
    debouncedInvite.token === invite.token
  const invitedGroup = sameInvite
    ? successData(inviteQuery.data?.data)?.group
    : undefined
  const lookupPending =
    signedInSameServer &&
    (!sameInvite || (inviteQuery.isFetching && inviteQuery.data === undefined))
  const lookupSettled =
    signedInSameServer && sameInvite && !inviteQuery.isFetching
  const invalidLink =
    lookupSettled &&
    (inviteQuery.data?.status === 404 || isNotFoundError(inviteQuery.error))
  const lookupError = lookupSettled && !invalidLink ? inviteQuery.error : null
  const lookupSuccess =
    signedInSameServer &&
    sameInvite &&
    inviteQuery.isSuccess &&
    invitedGroup !== undefined
  const continueDisabled =
    invite === null || (signedInSameServer && !lookupSuccess)

  const proceed = () => {
    if (!invite || continueDisabled) {
      return
    }
    if (target !== null && decision?.kind === "confirm") {
      undismissInviteLink(target.origin, target.token)
      router.push(inviteServerHref(target, value.trim()))
      return
    }
    router.replace({
      params: { pasted: value.trim(), token: invite.token },
      pathname: "/join/[token]",
    })
  }

  const continueLabel =
    anotherServer && invite?.origin
      ? `Continue to ${serverHost(invite.origin)}`
      : "Continue"

  const paste = async () => {
    try {
      setValue(await Clipboard.getStringAsync())
      setPasteError(null)
    } catch {
      setPasteError("Could not read the clipboard. Enter the invite link here.")
    }
  }

  const cardStyle = {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.card,
    borderWidth: 1,
    padding: 12,
  } as const

  const fieldError =
    pasteError ??
    (typed && !invite ? "That is not an invite link or token." : null)

  return (
    <Screen
      footer={
        <FormFooter>
          <Button
            disabled={continueDisabled}
            label={continueLabel}
            onPress={proceed}
          />
        </FormFooter>
      }
      scrollRef={scrollRef}
    >
      <ScreenHeader
        right={
          <HeaderAction
            accessibilityLabel="Cancel"
            label="Cancel"
            onPress={() =>
              router.canGoBack()
                ? router.back()
                : router.replace("/(tabs)/groups")
            }
          />
        }
        title="Join a group"
      />

      <View style={{ gap: 6 }}>
        <View onLayout={remember("invite")}>
          <TextField
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            autoFocus
            error={fieldError}
            keyboardType="url"
            label="Invite link"
            onBlur={releaseOnBlur("invite")}
            onChangeText={(text) => {
              setValue(text)
              setPasteError(null)
            }}
            onFocus={revealOnFocus("invite")}
            onSubmitEditing={proceed}
            placeholder="Paste invite link"
            returnKeyType="go"
            value={value}
          />
        </View>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 12,
          }}
        >
          <AppText style={{ flex: 1 }} tone="muted" variant="small">
            It works whether or not you are signed in.
          </AppText>
          <Button
            label="Paste"
            onPress={() => void paste()}
            style={{ height: 44, minHeight: 44, paddingHorizontal: 16 }}
            variant="secondary"
          />
        </View>
      </View>

      {invite && !invalidLink && !lookupError ? (
        <View style={{ ...cardStyle, flexDirection: "row", gap: 12 }}>
          {lookupPending ? (
            <>
              <GroupKindIcon kind="other" size="lg" />
              <View style={{ flex: 1, gap: 6 }}>
                <SkeletonText variant="heading" width="55%" />
                <SkeletonText variant="small" width="35%" />
              </View>
            </>
          ) : (
            <>
              <GroupKindIcon
                kind={
                  invitedGroup && !anotherServer ? invitedGroup.kind : "other"
                }
                size="lg"
              />
              <View style={{ flex: 1, gap: 4 }}>
                <AppText variant="heading">
                  {invitedGroup && !anotherServer
                    ? `Invite to ${invitedGroup.name}`
                    : `Invite on ${inviteHost}`}
                </AppText>
                {anotherServer ? (
                  <AppText tone="muted" variant="small">
                    This is a different server. You will sign in there, and
                    nothing is sent from this one.
                  </AppText>
                ) : signedInSameServer ? (
                  <AppText tone="muted" variant="small">
                    on {inviteHost}
                  </AppText>
                ) : null}
              </View>
            </>
          )}
        </View>
      ) : null}

      {invalidLink ? (
        <ErrorNotice message="This invite link is not valid." />
      ) : null}

      {lookupError ? (
        <ErrorNotice
          message={describeError(
            lookupError,
            "That invite link could not be opened."
          )}
          onRetry={() => void inviteQuery.refetch()}
        />
      ) : null}
    </Screen>
  )
}
