import type { Expense } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { File, Paths } from "expo-file-system"
import { Image } from "expo-image"
import * as Sharing from "expo-sharing"
import { useState } from "react"
import { Modal, Pressable, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { describeError } from "@/lib/errors"
import { receiptExtension } from "@/lib/expense-detail"
import { useSession } from "@/session/use-session"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { DetailSection } from "./section"

export function ReceiptSection({ expense }: { expense: Expense }) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const session = useSession()
  const toast = useToast()
  const [failed, setFailed] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)

  const receiptUrl = expense.receipt_url
  if (!session.origin || !receiptUrl) {
    return null
  }

  const uri = new URL(receiptUrl, session.origin).toString()
  const headers = session.token
    ? { Authorization: `Bearer ${session.token}` }
    : undefined
  const source = { headers, uri }

  const shareReceipt = async () => {
    setSharing(true)
    try {
      if (!(await Sharing.isAvailableAsync())) {
        toast.show({ message: "This device has no share sheet." })
        return
      }
      const response = await fetch(uri, { headers })
      if (!response.ok) {
        throw new Error("The server would not send the receipt.")
      }
      const contentType = response.headers.get("Content-Type") ?? ""
      const mediaType = contentType.split(";")[0] ?? ""
      const file = new File(
        Paths.cache,
        `chipin-receipt-${expense.id}-${Date.now()}.${receiptExtension(contentType)}`
      )
      file.create({ overwrite: true })
      await file.write(new Uint8Array(await response.arrayBuffer()))
      await Sharing.shareAsync(
        file.uri,
        mediaType === ""
          ? { dialogTitle: "Receipt" }
          : { dialogTitle: "Receipt", mimeType: mediaType }
      )
    } catch (error) {
      toast.show({
        message: describeError(error, "Could not open the receipt."),
      })
    } finally {
      setSharing(false)
    }
  }

  return (
    <DetailSection title="Receipt">
      {failed ? (
        <Pressable
          accessible
          accessibilityLabel="Open receipt in another app"
          accessibilityRole="button"
          onPress={() => void shareReceipt()}
          style={({ pressed }) => ({
            alignItems: "center",
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.control,
            borderWidth: 1,
            flexDirection: "row",
            gap: 10,
            minHeight: 52,
            opacity: pressed ? 0.7 : 1,
            paddingHorizontal: 14,
          })}
        >
          <Ionicons color={colors.ink} name="document-text-outline" size={20} />
          <AppText style={{ flex: 1 }} variant="small">
            {sharing ? "Preparing receipt…" : "Open receipt"}
          </AppText>
          <Ionicons color={colors.muted} name="share-outline" size={18} />
        </Pressable>
      ) : (
        <Pressable
          accessible
          accessibilityLabel="View receipt full screen"
          accessibilityRole="imagebutton"
          onPress={() => setViewerOpen(true)}
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
        >
          <Image
            accessibilityLabel="Receipt"
            contentFit="contain"
            onError={() => setFailed(true)}
            source={source}
            style={{
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: radii.card,
              borderWidth: 1,
              height: 220,
              width: "100%",
            }}
          />
        </Pressable>
      )}
      <Pressable
        accessible
        accessibilityLabel="Share receipt"
        accessibilityRole="button"
        disabled={sharing}
        hitSlop={8}
        onPress={() => void shareReceipt()}
        style={({ pressed }) => ({
          alignSelf: "flex-start",
          justifyContent: "center",
          minHeight: 44,
          opacity: pressed || sharing ? 0.6 : 1,
        })}
      >
        <AppText tone="accent" variant="small">
          Share receipt
        </AppText>
      </Pressable>

      <Modal
        animationType="fade"
        onRequestClose={() => setViewerOpen(false)}
        statusBarTranslucent
        transparent
        visible={viewerOpen}
      >
        <View style={{ backgroundColor: "#000000", flex: 1 }}>
          <Pressable
            accessible
            accessibilityLabel="Close receipt"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setViewerOpen(false)}
            style={{
              alignSelf: "flex-end",
              marginRight: 10,
              marginTop: insets.top + 6,
              padding: 10,
            }}
          >
            <Ionicons color="#FFFFFF" name="close" size={28} />
          </Pressable>
          <Image
            accessibilityLabel="Receipt"
            contentFit="contain"
            source={source}
            style={{ flex: 1 }}
          />
          <View style={{ height: insets.bottom }} />
        </View>
      </Modal>
    </DetailSection>
  )
}
