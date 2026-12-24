import { Ionicons } from "@expo/vector-icons"
import { CameraView, useCameraPermissions } from "expo-camera"
import * as Linking from "expo-linking"
import { useFocusEffect } from "expo-router"
import { useCallback, useRef, useState } from "react"
import { AppState, Modal, Pressable, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { AppText } from "@/components/text"
import { userCodeFromLink } from "@/lib/device-approval"
import { useTheme } from "@/theme/use-theme"

import { scannerPermissionRequest } from "./device-code-permission"

const SCAN_HINT = "Hold the code inside the frame."
const MISSED_HINT =
  "That is not a ChipIn sign-in code. Point the camera at the code your agent shows."

export function DeviceCodeScanner({
  onClose,
  onScan,
  visible,
}: {
  onClose: () => void
  onScan: (code: string) => void
  visible: boolean
}) {
  const { colors } = useTheme()
  const [permission, requestPermission, getPermission] = useCameraPermissions()
  const [hint, setHint] = useState(SCAN_HINT)
  const lastScan = useRef<string | null>(null)
  const autoPermissionRequested = useRef(false)

  const granted = permission?.granted === true
  const canAsk = permission?.canAskAgain === true

  useFocusEffect(
    useCallback(() => {
      if (!visible) {
        autoPermissionRequested.current = false
        return undefined
      }
      lastScan.current = null
      setHint(SCAN_HINT)
      const subscription = AppState.addEventListener("change", (status) => {
        if (status === "active") {
          void getPermission()
        }
      })
      return () => subscription.remove()
    }, [getPermission, visible])
  )

  // Android can leave canAskAgain true after a denial, so auto-request once
  // per opening while the explicit button stays a fresh request.
  useFocusEffect(
    useCallback(() => {
      if (!visible) {
        return undefined
      }
      const decision = scannerPermissionRequest({
        permission,
        requested: autoPermissionRequested.current,
      })
      autoPermissionRequested.current = decision.requested
      if (decision.request) {
        void requestPermission()
      }
      return undefined
    }, [permission, requestPermission, visible])
  )

  const read = (data: string) => {
    if (lastScan.current === data) {
      return
    }
    lastScan.current = data

    const code = userCodeFromLink(data)
    if (code === null) {
      setHint(MISSED_HINT)
      return
    }
    onScan(code)
  }

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <SafeAreaView
        edges={["top", "left", "right", "bottom"]}
        style={{ backgroundColor: colors.page, flex: 1 }}
      >
        <View
          style={{
            alignItems: "center",
            borderBottomColor: colors.border,
            borderBottomWidth: 1,
            flexDirection: "row",
            gap: 12,
            paddingHorizontal: 20,
            paddingVertical: 10,
          }}
        >
          <AppText style={{ flex: 1 }} variant="title">
            Scan QR code
          </AppText>
          <Pressable
            accessibilityLabel="Close"
            accessibilityRole="button"
            hitSlop={8}
            onPress={onClose}
            style={({ pressed }) => ({
              alignItems: "center",
              height: 44,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
              width: 44,
            })}
          >
            <Ionicons color={colors.muted} name="close" size={24} />
          </Pressable>
        </View>

        <View style={{ flex: 1, gap: 16, padding: 20 }}>
          {granted ? (
            <View
              style={{
                backgroundColor: colors.cardAlt,
                borderRadius: 16,
                flex: 1,
                overflow: "hidden",
              }}
            >
              <CameraView
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => read(data)}
                style={{ flex: 1 }}
              />
              <View
                pointerEvents="none"
                style={{
                  alignSelf: "center",
                  borderColor: colors.card,
                  borderRadius: 12,
                  borderWidth: 3,
                  height: 240,
                  left: "50%",
                  marginLeft: -120,
                  marginTop: -120,
                  position: "absolute",
                  top: "50%",
                  width: 240,
                }}
              />
            </View>
          ) : (
            <View
              style={{
                alignItems: "center",
                backgroundColor: colors.cardAlt,
                borderRadius: 16,
                flex: 1,
                gap: 16,
                justifyContent: "center",
                padding: 24,
              }}
            >
              <Ionicons color={colors.muted} name="camera-outline" size={32} />
              <AppText style={{ textAlign: "center" }} tone="muted">
                ChipIn needs the camera to scan a QR code. Turn the camera on in
                Settings, then come back.
              </AppText>
              <Button
                label="Open Settings"
                onPress={() => {
                  void Linking.openSettings()
                }}
                variant="secondary"
              />
              {canAsk ? (
                <Button
                  label="Allow camera"
                  onPress={() => void requestPermission()}
                  variant="secondary"
                />
              ) : null}
              <Button
                label="Enter code instead"
                onPress={onClose}
                variant="secondary"
              />
            </View>
          )}

          {granted ? (
            <AppText
              style={{ textAlign: "center" }}
              tone="muted"
              variant="small"
            >
              {hint}
            </AppText>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  )
}
