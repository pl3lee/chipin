import type { ExpenseEditorMode } from "@chipin/core/expense-editor"
import { View } from "react-native"
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context"
import { ButtonSkeleton } from "@/components/button"
import { CurrencyPickerSkeleton } from "@/components/currency-picker"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { contentColumn } from "@/components/screen"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { AMOUNT_FIELD_HEIGHT } from "./amount-field"
import { CATEGORY_TILE_SIZE } from "./category-picker"
import {
  DESCRIPTION_FIELD_HEIGHT,
  EDITOR_CONTENT_FRAME,
  EDITOR_HEADER_FRAME,
  editorFooterFrame,
  editorTitle,
} from "./expense-editor-form"
import { WITH_PILL_HEIGHT } from "./with-picker"

const WHO_PILL_WIDTH = 168
const CURRENCY_PICKER_WIDTH = 76
const SAVE_AND_NEW_WIDTH = 104
const DATE_CHIP_WIDTHS = [72, 92, 116] as const

export function ExpenseEditorSkeleton({
  error,
  mode,
  onCancel,
}: {
  error?: { message: string; onRetry: () => void }
  mode: ExpenseEditorMode
  onCancel: () => void
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()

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
            title={editorTitle(mode)}
          />
        </View>

        {error ? (
          <View style={EDITOR_CONTENT_FRAME}>
            <ErrorNotice message={error.message} onRetry={error.onRetry} />
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <View style={[EDITOR_CONTENT_FRAME, { flex: 1 }]}>
              <SkeletonBlock
                height={WITH_PILL_HEIGHT}
                radius={radii.pill}
                width={WHO_PILL_WIDTH}
              />

              <View style={{ flexDirection: "row", gap: 10 }}>
                <SkeletonBlock
                  height={CATEGORY_TILE_SIZE}
                  radius={radii.control}
                  width={CATEGORY_TILE_SIZE}
                />
                <View style={{ flex: 1 }}>
                  <SkeletonBlock
                    height={DESCRIPTION_FIELD_HEIGHT}
                    radius={radii.control}
                  />
                </View>
              </View>

              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <SkeletonBlock
                    height={AMOUNT_FIELD_HEIGHT}
                    radius={radii.control}
                  />
                </View>
                <View style={{ width: CURRENCY_PICKER_WIDTH }}>
                  <CurrencyPickerSkeleton compact />
                </View>
              </View>

              <View style={{ gap: 2 }}>
                <SkeletonText variant="body" width="85%" />
                <SkeletonText variant="body" width="45%" />
              </View>

              <View style={{ gap: 10 }}>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                >
                  {DATE_CHIP_WIDTHS.map((width) => (
                    <SkeletonBlock
                      height={WITH_PILL_HEIGHT}
                      key={`date-chip-skeleton-${width}`}
                      radius={radii.pill}
                      width={width}
                    />
                  ))}
                </View>
                <SkeletonText variant="small" width={40} />
              </View>
            </View>

            <View
              style={[
                editorFooterFrame(colors),
                { bottom: 0, paddingBottom: insets.bottom },
              ]}
            >
              {mode === "create" ? (
                <ButtonSkeleton width={SAVE_AND_NEW_WIDTH} />
              ) : null}
              <View style={{ flex: 1 }}>
                <ButtonSkeleton />
              </View>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  )
}
