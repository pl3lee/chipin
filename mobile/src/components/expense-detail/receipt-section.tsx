import type { Expense } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { File, Paths } from "expo-file-system"
import { Image } from "expo-image"
import * as Sharing from "expo-sharing"
import { useLayoutEffect, useRef, useState } from "react"
import {
  AccessibilityInfo,
  Modal,
  Platform,
  Pressable,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { ErrorNotice } from "@/components/error-notice"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { describeError } from "@/lib/errors"
import { receiptExtension } from "@/lib/expense-detail"
import { useSession } from "@/session/use-session"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { DetailSection } from "./section"

export function ReceiptSection({ expense }: { expense: Expense }) {
  const session = useSession()
  if (!session.origin || !expense.receipt_url) {
    return null
  }

  const uri = new URL(expense.receipt_url, session.origin).toString()
  const headers = session.token
    ? { Authorization: `Bearer ${session.token}` }
    : undefined
  return (
    <ReceiptAttachment
      expenseId={expense.id}
      key={`${expense.id}:${uri}`}
      source={{ headers, uri }}
    />
  )
}

function ReceiptAttachment({
  expenseId,
  source,
}: {
  expenseId: string
  source: { headers?: { Authorization: string }; uri: string }
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const toast = useToast()
  const [failed, setFailed] = useState(false)
  const shareInFlight = useRef(false)
  const [sharing, setSharing] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerError, setViewerError] = useState<string | null>(null)
  const viewerGeneration = useRef(0)
  const mounted = useRef(false)

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const closeViewer = () => {
    viewerGeneration.current += 1
    setViewerError(null)
    setViewerOpen(false)
  }

  const shareReceipt = async (inViewer = false) => {
    if (shareInFlight.current) {
      return
    }
    shareInFlight.current = true
    setSharing(true)
    if (inViewer) {
      setViewerError(null)
    }
    const generation = viewerGeneration.current
    const isCurrent = () =>
      mounted.current && (!inViewer || viewerGeneration.current === generation)

    const reportError = (message: string) => {
      if (!isCurrent()) {
        return
      }
      if (inViewer) {
        setViewerError(message)
        if (Platform.OS === "ios") {
          AccessibilityInfo.announceForAccessibility(message)
        }
      } else {
        toast.show({ message })
      }
    }

    try {
      if (!(await Sharing.isAvailableAsync())) {
        reportError("This device has no share sheet.")
        return
      }
      if (!isCurrent()) {
        return
      }
      const response = await fetch(source.uri, { headers: source.headers })
      if (!response.ok) {
        throw new Error("The server would not send the receipt.")
      }
      const contentType = response.headers.get("Content-Type") ?? ""
      const mediaType = contentType.split(";")[0] ?? ""
      const file = new File(
        Paths.cache,
        `chipin-receipt-${expenseId}-${Date.now()}.${receiptExtension(contentType)}`
      )
      file.create({ overwrite: true })
      await file.write(new Uint8Array(await response.arrayBuffer()))
      if (!isCurrent()) {
        return
      }
      await Sharing.shareAsync(
        file.uri,
        mediaType === ""
          ? { dialogTitle: "Receipt" }
          : { dialogTitle: "Receipt", mimeType: mediaType }
      )
    } catch (error) {
      reportError(describeError(error, "Could not open the receipt."))
    } finally {
      shareInFlight.current = false
      if (mounted.current) {
        setSharing(false)
      }
    }
  }

  const shareAction = (inViewer = false) => (
    <Pressable
      accessible
      accessibilityLabel="Share receipt"
      accessibilityRole="button"
      accessibilityState={{ busy: sharing, disabled: sharing }}
      disabled={sharing}
      onPress={() => void shareReceipt(inViewer)}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        flexShrink: 1,
        justifyContent: "center",
        minHeight: 48,
        minWidth: 48,
        opacity: pressed || sharing ? 0.6 : 1,
        paddingHorizontal: inViewer ? 12 : 0,
      })}
    >
      <AppText
        style={inViewer ? { color: "#FFFFFF" } : undefined}
        tone="accent"
        variant="small"
      >
        {sharing ? "Preparing receipt…" : "Share receipt"}
      </AppText>
    </Pressable>
  )

  return (
    <DetailSection title="Receipt">
      {failed ? (
        <Pressable
          accessible
          accessibilityLabel="Open receipt in another app"
          accessibilityRole="button"
          accessibilityState={{ busy: sharing, disabled: sharing }}
          disabled={sharing}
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
            opacity: pressed || sharing ? 0.7 : 1,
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
      {shareAction()}

      <Modal
        animationType="fade"
        onRequestClose={closeViewer}
        statusBarTranslucent
        transparent
        visible={viewerOpen}
      >
        <View
          style={{
            backgroundColor: "#000000",
            flex: 1,
            paddingBottom: insets.bottom,
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingTop: insets.top,
          }}
        >
          <View
            style={{
              alignItems: "flex-start",
              flexDirection: "row",
              justifyContent: "space-between",
              paddingHorizontal: 10,
              paddingTop: 6,
            }}
          >
            {shareAction(true)}
            <Pressable
              accessible
              accessibilityLabel="Close receipt"
              accessibilityRole="button"
              onPress={closeViewer}
              style={({ pressed }) => ({
                alignItems: "center",
                justifyContent: "center",
                minHeight: 48,
                minWidth: 48,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Ionicons color="#FFFFFF" name="close" size={28} />
            </Pressable>
          </View>
          {viewerError ? (
            <View style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
              <ErrorNotice message={viewerError} />
            </View>
          ) : null}
          <Image
            accessibilityLabel="Receipt"
            contentFit="contain"
            source={source}
            style={{ flex: 1 }}
          />
        </View>
      </Modal>
    </DetailSection>
  )
}
