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
  const { colors } = useTheme()
  const [busy, setBusy] = useState<Busy>(null)
  const [photoStatus, setStatus] = useState<
    | { kind: "error" | "success"; message: string }
    | { kind: "refresh"; change: ProfilePhotoChange; previousUrl: string }
    | null
  >(null)
  const hasPhoto = Boolean(me.avatar_url)

  const status =
    photoStatus?.kind === "refresh" && me.avatar_url !== photoStatus.previousUrl
      ? {
          kind: "success" as const,
          message: profilePhotoSavedMessage(photoStatus.change),
        }
      : photoStatus
  const refreshFailure = status?.kind === "refresh" ? status : null
  const canChangePhoto = busy === null && refreshFailure === null

  const refreshAfterSave = async (change: ProfilePhotoChange) => {
    try {
      await refreshProfileAfterPhoto(queryClient)
      setStatus({ kind: "success", message: profilePhotoSavedMessage(change) })
    } catch {
      setStatus({ change, kind: "refresh", previousUrl: me.avatar_url })
    } finally {
      setBusy(null)
    }
  }

  const choosePhoto = async () => {
    if (!canChangePhoto) {
      return
    }
    setBusy("pick")
    const picked = await pickProfilePhoto()
    if (picked.status === "canceled") {
      setBusy(null)
      return
    }
    if (picked.status === "error") {
      setStatus({ kind: "error", message: picked.message })
      setBusy(null)
      return
    }

    setStatus(null)
    setBusy("upload")
    try {
      await uploadProfilePhoto(picked.photo)
    } catch (caught) {
      setStatus({
        kind: "error",
        message: describeError(
          caught,
          "Could not update your photo. Try again."
        ),
      })
      setBusy(null)
      return
    }

    await refreshAfterSave("updated")
  }

  const removePhoto = async () => {
    if (!canChangePhoto) {
      return
    }
    setStatus(null)
    setBusy("remove")
    try {
      await deleteAvatar.mutateAsync()
    } catch (caught) {
      setStatus({
        kind: "error",
        message: describeError(
          caught,
          "Could not remove your photo. Try again."
        ),
      })
      setBusy(null)
      return
    }

    await refreshAfterSave("removed")
  }

  const retryRefresh = async () => {
    if (busy !== null || refreshFailure === null) {
      return
    }
    setBusy("refresh")
    try {
      await retryProfilePhotoRefresh(queryClient)
      setStatus({
        kind: "success",
        message: profilePhotoSavedMessage(refreshFailure.change),
      })
    } catch {
      return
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
          disabled={!canChangePhoto}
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
            disabled={!canChangePhoto}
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

      {status ? (
        <View style={{ alignSelf: "stretch", gap: 6 }}>
          {status.kind === "refresh" ? (
            <>
              <Notice
                message={profilePhotoRefreshMessage(status.change)}
                tone="error"
              />
              <Button
                label="Refresh profile"
                loading={refreshing}
                onPress={() => void retryRefresh()}
                variant="secondary"
              />
            </>
          ) : (
            <Notice message={status.message} tone={status.kind} />
          )}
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
