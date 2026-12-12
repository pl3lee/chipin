import { Ionicons } from "@expo/vector-icons"
import * as DocumentPicker from "expo-document-picker"
import { Image } from "expo-image"
import * as ImagePicker from "expo-image-picker"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

/** A receipt picked on the device and not uploaded yet. */
export type EditorReceipt = {
  mimeType: string
  name: string
  sizeBytes: number | null
  uri: string
}

const fromImagePicker = (
  asset: ImagePicker.ImagePickerAsset
): EditorReceipt => ({
  mimeType: asset.mimeType ?? "image/jpeg",
  name: asset.fileName ?? "receipt.jpg",
  sizeBytes: asset.fileSize ?? null,
  uri: asset.uri,
})

export function ReceiptField({
  onRemove,
  onSelect,
  receipt,
  receiptUrl,
  removeReceipt,
}: {
  onRemove: () => void
  onSelect: (receipt: EditorReceipt) => void
  receipt: EditorReceipt | null
  receiptUrl: string | null
  removeReceipt: boolean
}) {
  const { colors } = useTheme()
  const [error, setError] = useState<string | null>(null)
  const attached = receipt !== null || (receiptUrl !== null && !removeReceipt)
  const isImage = receipt?.mimeType.startsWith("image/") ?? false

  const takePhoto = async () => {
    setError(null)
    const permission = await ImagePicker.requestCameraPermissionsAsync()
    if (!permission.granted) {
      setError("ChipIn needs camera access to photograph a receipt.")
      return
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    })
    const asset = result.assets?.[0]
    if (!result.canceled && asset) {
      onSelect(fromImagePicker(asset))
    }
  }

  const pickPhoto = async () => {
    setError(null)
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      setError("ChipIn needs access to your photos to attach a receipt.")
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    })
    const asset = result.assets?.[0]
    if (!result.canceled && asset) {
      onSelect(fromImagePicker(asset))
    }
  }

  const pickFile = async () => {
    setError(null)
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: false,
      multiple: false,
      type: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
    })
    const asset = result.assets?.[0]
    if (!result.canceled && asset) {
      onSelect({
        mimeType: asset.mimeType ?? "application/pdf",
        name: asset.name,
        sizeBytes: asset.size ?? null,
        uri: asset.uri,
      })
    }
  }

  return (
    <View
      style={{
        borderColor: colors.border,
        borderRadius: radii.card,
        borderStyle: "dashed",
        borderWidth: 1,
        gap: 10,
        padding: 12,
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
        {isImage && receipt ? (
          <Image
            contentFit="cover"
            source={{ uri: receipt.uri }}
            style={{
              borderColor: colors.border,
              borderRadius: 8,
              borderWidth: 1,
              height: 52,
              width: 52,
            }}
          />
        ) : (
          <View
            style={{
              alignItems: "center",
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: 8,
              borderWidth: 1,
              height: 52,
              justifyContent: "center",
              width: 52,
            }}
          >
            <Ionicons
              color={colors.muted}
              name={attached ? "document-text-outline" : "image-outline"}
              size={22}
            />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <AppText numberOfLines={1} variant="small">
            {receipt
              ? receipt.name
              : attached
                ? "Receipt attached"
                : "Attach a receipt"}
          </AppText>
          <AppText tone="muted" variant="caption">
            A photo or PDF up to 10 MB.
          </AppText>
        </View>
        {attached ? (
          <Pressable
            accessibilityLabel="Remove receipt"
            accessibilityRole="button"
            hitSlop={6}
            onPress={onRemove}
            style={({ pressed }) => ({
              opacity: pressed ? 0.5 : 1,
              padding: 6,
            })}
          >
            <Ionicons color={colors.owe} name="trash-outline" size={20} />
          </Pressable>
        ) : null}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <ReceiptButton
          icon="camera-outline"
          label={attached ? "Replace" : "Camera"}
          onPress={() => void takePhoto()}
        />
        <ReceiptButton
          icon="images-outline"
          label="Photos"
          onPress={() => void pickPhoto()}
        />
        <ReceiptButton
          icon="document-outline"
          label="File"
          onPress={() => void pickFile()}
        />
      </View>

      {error ? (
        <AppText tone="owe" variant="caption">
          {error}
        </AppText>
      ) : null}
    </View>
  )
}

function ReceiptButton({
  icon,
  label,
  onPress,
}: {
  icon: "camera-outline" | "document-outline" | "images-outline"
  label: string
  onPress: () => void
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        borderColor: colors.border,
        borderRadius: radii.control,
        borderWidth: 1,
        flexDirection: "row",
        gap: 6,
        minHeight: 44,
        opacity: pressed ? 0.6 : 1,
        paddingHorizontal: 12,
      })}
    >
      <Ionicons color={colors.accent} name={icon} size={18} />
      <AppText variant="small">{label}</AppText>
    </Pressable>
  )
}
