import { MAX_AVATAR_BYTES } from "@chipin/core/avatar"
import type { MeResponseBody } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { Image } from "expo-image"
import { useState } from "react"
import { ActivityIndicator, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { Notice } from "@/components/notice"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { getGetV1MeQueryKey, useDeleteV1MeAvatar } from "@/generated/api/client"
import { useAvatarSource } from "@/lib/avatar-source"
import { describeError } from "@/lib/errors"
import { showProfilePhoto } from "@/lib/profile-photo"
import { pickProfilePhoto } from "@/lib/profile-photo-picker"
import { uploadProfilePhoto } from "@/lib/profile-photo-upload"
import { useTheme } from "@/theme/use-theme"

const PHOTO_SIZE = 96
const MAX_AVATAR_MB = Math.round(MAX_AVATAR_BYTES / (1024 * 1024))

type Busy = "pick" | "remove" | "upload" | null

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
      await queryClient.invalidateQueries({
        queryKey: getGetV1MeQueryKey(),
      })
      toast.show({ check: true, message: "Photo updated." })
    } catch (caught) {
      setError(describeError(caught, "Could not update your photo. Try again."))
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
      await queryClient.invalidateQueries({
        queryKey: getGetV1MeQueryKey(),
      })
      toast.show({ check: true, message: "Photo removed." })
    } catch (caught) {
      setError(describeError(caught, "Could not remove your photo. Try again."))
    } finally {
      setBusy(null)
    }
  }

  const uploading = busy === "upload"
  const removing = busy === "remove"
  const showBusy = uploading || removing

  return (
    <View style={{ alignItems: "center", gap: 10 }}>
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

      <View style={{ flexDirection: "row", gap: 8, width: "100%" }}>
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
          style={{ flex: 1, paddingHorizontal: 12 }}
          variant="secondary"
        />
        {hasPhoto ? (
          <Button
            disabled={busy !== null}
            label={removing ? "Removing…" : "Remove photo"}
            onPress={() => void removePhoto()}
            style={{ flex: 1, paddingHorizontal: 12 }}
            variant="destructive"
          />
        ) : null}
      </View>

      <AppText tone="muted" variant="caption">
        JPEG or PNG, up to {MAX_AVATAR_MB} MB.
      </AppText>

      {error ? (
        <View style={{ alignSelf: "stretch" }}>
          <Notice message={error} tone="error" />
        </View>
      ) : null}
    </View>
  )
}
