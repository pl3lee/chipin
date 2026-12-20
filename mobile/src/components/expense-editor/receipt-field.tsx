import { Ionicons } from "@expo/vector-icons"
import * as DocumentPicker from "expo-document-picker"
import { Image } from "expo-image"
import * as ImagePicker from "expo-image-picker"
import * as Sharing from "expo-sharing"
import { useState } from "react"
import { Pressable, View } from "react-native"
import { AppText } from "@/components/text"
import { describeError } from "@/lib/errors"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"
import { EditorSheet } from "./sheet"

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
  const [failedImage, setFailedImage] = useState<EditorReceipt | null>(null)
  const [viewedImage, setViewedImage] = useState<EditorReceipt | null>(null)
  const [opening, setOpening] = useState(false)
  const isImage = receipt?.mimeType.startsWith("image/") ?? false
  const isPdf = receipt?.mimeType === "application/pdf"
  const showImage = isImage && failedImage !== receipt

  const viewReceipt = async () => {
    if (!receipt || opening) {
      return
    }
    setError(null)
    if (showImage) {
      setViewedImage(receipt)
      return
    }
    setOpening(true)
    try {
      if (!(await Sharing.isAvailableAsync())) {
        setError("This device has no app picker for opening the receipt.")
        return
      }
      await Sharing.shareAsync(receipt.uri, {
        dialogTitle: "Open receipt",
        mimeType: receipt.mimeType,
      })
    } catch (caught) {
      setError(describeError(caught, "Could not open the receipt."))
    } finally {
      setOpening(false)
    }
  }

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
      copyToCacheDirectory: true,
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
        {showImage && receipt ? (
          <Image
            contentFit="cover"
            onError={() => setFailedImage(receipt)}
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
          <AppText variant="small">
            {receipt
              ? receipt.name
              : attached
                ? "Receipt attached"
                : "Attach a receipt"}
          </AppText>
          <AppText tone="muted" variant="caption">
            {isPdf
              ? "PDF document"
              : isImage
                ? showImage
                  ? "Photo"
                  : "Photo preview unavailable."
                : attached
                  ? "Photo or PDF"
                  : "A photo or PDF up to 10 MB."}
          </AppText>
        </View>
        {attached ? (
          <Pressable
            accessibilityLabel="Remove receipt"
            accessibilityRole="button"
            onPress={onRemove}
            style={({ pressed }) => ({
              alignItems: "center",
              justifyContent: "center",
              minHeight: 44,
              minWidth: 44,
              opacity: pressed ? 0.5 : 1,
            })}
          >
            <Ionicons color={colors.owe} name="trash-outline" size={20} />
          </Pressable>
        ) : null}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {receipt ? (
          <ReceiptButton
            disabled={opening}
            icon="eye-outline"
            label={
              isPdf ? "View PDF" : showImage ? "View photo" : "Open receipt"
            }
            onPress={() => void viewReceipt()}
          />
        ) : null}
        <ReceiptButton
          icon="camera-outline"
          label={attached ? "Retake photo" : "Camera"}
          onPress={() => void takePhoto()}
        />
        <ReceiptButton
          icon="images-outline"
          label="Photos"
          onPress={() => void pickPhoto()}
        />
        <ReceiptButton
          icon="document-outline"
          label={isPdf ? "Replace file" : "File"}
          onPress={() => void pickFile()}
        />
      </View>

      {error ? (
        <AppText accessibilityLiveRegion="polite" tone="owe" variant="caption">
          {error}
        </AppText>
      ) : null}
      {viewedImage && viewedImage === receipt ? (
        <EditorSheet
          onClose={() => setViewedImage(null)}
          title={viewedImage.name}
          visible
        >
          <Image
            accessible
            accessibilityLabel="Receipt photo"
            contentFit="contain"
            onError={() => {
              setFailedImage(viewedImage)
              setViewedImage(null)
              setError("The photo preview couldn't load. Try Open receipt.")
            }}
            source={{ uri: viewedImage.uri }}
            style={{ flex: 1 }}
          />
        </EditorSheet>
      ) : null}
    </View>
  )
}

function ReceiptButton({
  disabled = false,
  icon,
  label,
  onPress,
}: {
  disabled?: boolean
  icon: "camera-outline" | "document-outline" | "eye-outline" | "images-outline"
  label: string
  onPress: () => void
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        borderColor: colors.border,
        borderRadius: radii.control,
        borderWidth: 1,
        flexDirection: "row",
        gap: 6,
        minHeight: 44,
        opacity: pressed || disabled ? 0.6 : 1,
        paddingHorizontal: 12,
      })}
    >
      <Ionicons color={colors.accent} name={icon} size={18} />
      <AppText variant="small">{label}</AppText>
    </Pressable>
  )
}
