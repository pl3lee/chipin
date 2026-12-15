import { View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import {
  BottomSheetModal,
  useSheetAction,
} from "@/components/bottom-sheet-modal"
import { Button } from "@/components/button"
import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

const SHEET_MAX_WIDTH = 560

/**
 * The one decision dialog on mobile: a title, one sentence of detail, and
 * Cancel plus the confirming action. Back, the backdrop and Cancel all dismiss
 * it without running the action; the action runs after the sheet has left.
 */
export function ConfirmSheet({
  cancelLabel = "Cancel",
  confirmLabel,
  destructive = false,
  message,
  onCancel,
  onConfirm,
  title,
  visible,
}: {
  cancelLabel?: string
  confirmLabel: string
  destructive?: boolean
  message?: string
  onCancel: () => void
  onConfirm: () => void
  title: string
  visible: boolean
}) {
  const { colors } = useTheme()

  return (
    <BottomSheetModal onClose={onCancel} visible={visible}>
      <SafeAreaView
        edges={["bottom", "left", "right"]}
        style={{
          alignSelf: "center",
          backgroundColor: colors.page,
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          maxWidth: SHEET_MAX_WIDTH,
          width: "100%",
        }}
      >
        <View style={{ gap: 10, padding: 20 }}>
          <View style={{ gap: 4, paddingBottom: 4 }}>
            <AppText variant="title">{title}</AppText>
            {message ? (
              <AppText tone="muted" variant="small">
                {message}
              </AppText>
            ) : null}
          </View>
          <Button label={cancelLabel} onPress={onCancel} variant="secondary" />
          <ConfirmAction
            destructive={destructive}
            label={confirmLabel}
            onPress={onConfirm}
          />
        </View>
      </SafeAreaView>
    </BottomSheetModal>
  )
}

function ConfirmAction({
  destructive,
  label,
  onPress,
}: {
  destructive: boolean
  label: string
  onPress: () => void
}) {
  const runInSheet = useSheetAction()

  return (
    <Button
      label={label}
      onPress={() => runInSheet(onPress)}
      variant={destructive ? "destructive" : "primary"}
    />
  )
}
