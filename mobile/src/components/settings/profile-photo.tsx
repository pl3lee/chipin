import { MAX_AVATAR_BYTES } from "@chipin/core/avatar"
import type { MeResponseBody } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { Image } from "expo-image"
import { useState } from "react"
import { ActivityIndicator, View, type ViewStyle } from "react-native"

import { Avatar } from "@/components/avatar"
import { Button, ButtonSkeleton } from "@/components/button"
import { Notice } from "@/components/notice"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { useDeleteV1MeAvatar } from "@/generated/api/client"
import { useAvatarSource } from "@/lib/avatar-source"
import { describeError } from "@/lib/errors"
import {
  type ProfilePhotoChange,
  profilePhotoRefreshMessage,
  profilePhotoSavedMessage,
  showProfilePhoto,
} from "@/lib/profile-photo"
import { pickProfilePhoto } from "@/lib/profile-photo-picker"
import {
  refreshProfileAfterPhoto,
  retryProfilePhotoRefresh,
} from "@/lib/profile-photo-refresh"
import { uploadProfilePhoto } from "@/lib/profile-photo-upload"
import { useTheme } from "@/theme/use-theme"

const PHOTO_SIZE = 96
const PHOTO_CAPTION_WIDTH = 160
const MAX_AVATAR_MB = Math.round(MAX_AVATAR_BYTES / (1024 * 1024))
const PHOTO_CAPTION = `JPEG or PNG, up to ${MAX_AVATAR_MB} MB.`
const EDITOR_LAYOUT: ViewStyle = { alignItems: "center", gap: 10 }
const ACTIONS_LAYOUT: ViewStyle = {
  flexDirection: "row",
  gap: 8,
  width: "100%",
}
const ACTION_LAYOUT: ViewStyle = { flex: 1, paddingHorizontal: 12 }

type Busy = "pick" | "refresh" | "remove" | "upload" | null

export function ProfilePhotoImage({
  avatarUrl,
  isPlaceholder = false,
  name,
  personId,
  size = 40,
}: {
  avatarUrl: string
  isPlaceholder?: boolean
  name: string
  personId: string
  size?: number
}) {
  const source = useAvatarSource(avatarUrl)
  const [failedUri, setFailedUri] = useState<string | null>(null)
  const sourceUri = source?.uri

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        borderRadius: size / 2,
        height: size,
        overflow: "hidden",
        width: size,
      }}
    >
      <Avatar
        id={personId}
        isPlaceholder={isPlaceholder}
        name={name}
        size={size}
      />
      {source && showProfilePhoto(sourceUri, failedUri) ? (
        <Image
          contentFit="cover"
          onError={() => setFailedUri(sourceUri ?? null)}
          source={source}
          style={{ bottom: 0, left: 0, position: "absolute", right: 0, top: 0 }}
        />
      ) : null}
    </View>
  )
}

export function ProfilePhotoEditor({ me }: { me: MeResponseBody }) {
  const queryClient = useQueryClient()
  const deleteAvatar = useDeleteV1MeAvatar()
  const toast = useToast()
  const { colors } = useTheme()
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshFailure, setRefreshFailure] = useState<{
    change: ProfilePhotoChange
    detail: string
  } | null>(null)
  const hasPhoto = Boolean(me.avatar_url)

  const choosePhoto = async () => {
    if (busy !== null) {
      return
    }
    setError(null)
    setBusy("pick")
    const picked = await pickProfilePhoto()
    if (picked.status === "canceled") {
      setBusy(null)
      return
    }
    if (picked.status === "error") {
      setError(picked.message)
      setBusy(null)
      return
    }

    setBusy("upload")
    try {
      await uploadProfilePhoto(picked.photo)
    } catch (caught) {
      setError(describeError(caught, "Could not update your photo. Try again."))
      setBusy(null)
      return
    }

    try {
      await refreshProfileAfterPhoto(queryClient)
      setRefreshFailure(null)
      toast.show({ check: true, message: profilePhotoSavedMessage("updated") })
    } catch (caught) {
      setRefreshFailure({
        change: "updated",
        detail: describeError(caught, "Could not refresh your profile."),
      })
    } finally {
      setBusy(null)
    }
  }

  const removePhoto = async () => {
    if (busy !== null) {
      return
    }
    setError(null)
    setBusy("remove")
    try {
      await deleteAvatar.mutateAsync()
    } catch (caught) {
      setError(describeError(caught, "Could not remove your photo. Try again."))
      setBusy(null)
      return
    }

    try {
      await refreshProfileAfterPhoto(queryClient)
      setRefreshFailure(null)
      toast.show({ check: true, message: profilePhotoSavedMessage("removed") })
    } catch (caught) {
      setRefreshFailure({
        change: "removed",
        detail: describeError(caught, "Could not refresh your profile."),
      })
    } finally {
      setBusy(null)
    }
  }

  const retryRefresh = async () => {
    if (busy !== null || refreshFailure === null) {
      return
    }
    setBusy("refresh")
    try {
      await retryProfilePhotoRefresh(queryClient)
      setRefreshFailure(null)
      toast.show({ check: true, message: "Profile refreshed." })
    } catch (caught) {
      setRefreshFailure({
        change: refreshFailure.change,
        detail: describeError(caught, "Could not refresh your profile."),
      })
    } finally {
      setBusy(null)
    }
  }

  const uploading = busy === "upload"
  const removing = busy === "remove"
  const refreshing = busy === "refresh"
  const showBusy = uploading || removing || refreshing

  return (
    <View style={EDITOR_LAYOUT}>
      <View
        style={{
          height: PHOTO_SIZE,
          position: "relative",
          width: PHOTO_SIZE,
        }}
      >
        <ProfilePhotoImage
          avatarUrl={me.avatar_url}
          isPlaceholder={me.is_placeholder}
          name={me.name}
          personId={me.id}
          size={PHOTO_SIZE}
        />
        {showBusy ? (
          <View
            style={{
              alignItems: "center",
              backgroundColor: colors.card,
              borderRadius: PHOTO_SIZE / 2,
              bottom: 0,
              justifyContent: "center",
              left: 0,
              opacity: 0.82,
              position: "absolute",
              right: 0,
              top: 0,
            }}
          >
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : null}
      </View>

      <View style={ACTIONS_LAYOUT}>
        <Button
          disabled={busy !== null}
          label={
            uploading
              ? "Uploading…"
              : hasPhoto
                ? "Replace photo"
                : "Choose photo"
          }
          onPress={() => void choosePhoto()}
          style={ACTION_LAYOUT}
          variant="secondary"
        />
        {hasPhoto ? (
          <Button
            disabled={busy !== null}
            label={removing ? "Removing…" : "Remove photo"}
            onPress={() => void removePhoto()}
            style={ACTION_LAYOUT}
            variant="destructive"
          />
        ) : null}
      </View>

      <AppText tone="muted" variant="caption">
        {PHOTO_CAPTION}
      </AppText>

      {error ? (
        <View style={{ alignSelf: "stretch" }}>
          <Notice message={error} tone="error" />
        </View>
      ) : null}

      {refreshFailure ? (
        <View style={{ alignSelf: "stretch" }}>
          <Notice
            message={`${profilePhotoRefreshMessage(refreshFailure.change)} ${refreshFailure.detail}`}
            onRetry={() => void retryRefresh()}
            retryLabel="Retry refresh"
            tone="error"
          />
        </View>
      ) : null}
    </View>
  )
}

export function ProfilePhotoEditorSkeleton() {
  return (
    <View style={EDITOR_LAYOUT}>
      <SkeletonCircle size={PHOTO_SIZE} />
      <View style={ACTIONS_LAYOUT}>
        <View style={{ flex: 1 }}>
          <ButtonSkeleton />
        </View>
        <View style={{ flex: 1 }}>
          <ButtonSkeleton />
        </View>
      </View>
      <SkeletonText variant="caption" width={PHOTO_CAPTION_WIDTH} />
    </View>
  )
}
