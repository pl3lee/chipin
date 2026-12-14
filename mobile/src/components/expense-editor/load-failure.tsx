import { View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { contentColumn } from "@/components/screen"
import { useTheme } from "@/theme/use-theme"
import {
  EDITOR_CONTENT_FRAME,
  EDITOR_HEADER_FRAME,
} from "./expense-editor-form"

export function EditorLoadFailure({
  message,
  onCancel,
  onRetry,
  title,
}: {
  message: string
  onCancel: () => void
  onRetry: () => void
  title: string
}) {
  const { colors } = useTheme()
  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <View style={[{ flex: 1 }, contentColumn]}>
        <View style={EDITOR_HEADER_FRAME}>
          <ScreenHeader
            right={
              <HeaderAction
                accessibilityLabel="Cancel"
                label="Cancel"
                onPress={onCancel}
              />
            }
            title={title}
          />
        </View>
        <View style={EDITOR_CONTENT_FRAME}>
          <ErrorNotice message={message} onRetry={onRetry} retryLabel="Retry" />
        </View>
      </View>
    </SafeAreaView>
  )
}
