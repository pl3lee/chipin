import type { ComponentRef, ReactNode, RefObject } from "react"
import type {
  DimensionValue,
  KeyboardTypeOptions,
  StyleProp,
  TextInputProps,
  ViewStyle,
} from "react-native"
import { StyleSheet, TextInput, View } from "react-native"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { SkeletonBlock, SkeletonText } from "./skeleton"
import { AppText } from "./text"

export const FIELD_HEIGHT = 50
export const FIELD_HEIGHT_MONO = 52

const LABEL_GAP = 6

export function TextField({
  autoCapitalize = "none",
  autoComplete,
  autoCorrect = false,
  autoFocus = false,
  editable = true,
  error,
  hint,
  inputRef,
  keyboardType,
  label,
  maxLength,
  mono = false,
  onBlur,
  onChangeText,
  onFocus,
  onSubmitEditing,
  placeholder,
  prefix,
  returnKeyType,
  secureTextEntry = false,
  style,
  suffix,
  testID,
  textContentType,
  trailing,
  value,
}: {
  autoCapitalize?: "none" | "sentences" | "words" | "characters"
  autoComplete?: TextInputProps["autoComplete"]
  autoCorrect?: boolean
  autoFocus?: boolean
  editable?: boolean
  error?: string | null
  hint?: string
  inputRef?: RefObject<ComponentRef<typeof TextInput> | null>
  keyboardType?: KeyboardTypeOptions
  label: string
  maxLength?: number
  mono?: boolean
  onBlur?: () => void
  onChangeText: (value: string) => void
  onFocus?: () => void
  onSubmitEditing?: () => void
  placeholder?: string
  prefix?: string
  returnKeyType?: "done" | "go" | "next" | "search"
  secureTextEntry?: boolean
  style?: StyleProp<ViewStyle>
  suffix?: string
  testID?: string
  textContentType?: TextInputProps["textContentType"]
  trailing?: ReactNode
  value: string
}) {
  const { colors, fonts } = useTheme()

  return (
    <View style={[{ gap: LABEL_GAP }, style]}>
      <AppText tone="muted" variant="small">
        {label}
      </AppText>
      <View
        style={{
          alignItems: "center",
          backgroundColor: colors.card,
          borderColor: error ? colors.owe : colors.fieldBorder,
          borderRadius: radii.control,
          borderWidth: 1,
          flexDirection: "row",
          minHeight: mono ? FIELD_HEIGHT_MONO : FIELD_HEIGHT,
          paddingHorizontal: 14,
        }}
      >
        {prefix ? (
          <AppText
            style={{
              fontFamily: fonts.mono,
              marginRight: mono ? 0 : 6,
              ...(mono ? { fontSize: 20 } : null),
            }}
            tone="muted"
          >
            {prefix}
          </AppText>
        ) : null}
        <TextInput
          accessibilityLabel={label}
          ref={inputRef}
          autoCapitalize={autoCapitalize}
          autoComplete={autoComplete}
          autoCorrect={autoCorrect}
          autoFocus={autoFocus}
          editable={editable}
          keyboardType={keyboardType}
          maxLength={maxLength}
          onBlur={onBlur}
          onChangeText={onChangeText}
          onFocus={onFocus}
          onSubmitEditing={onSubmitEditing}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          returnKeyType={returnKeyType}
          secureTextEntry={secureTextEntry}
          selectionColor={colors.accent}
          textContentType={textContentType}
          style={[
            styles.input,
            mono ? styles.monoInput : null,
            {
              color: editable ? colors.ink : colors.muted,
              fontFamily: mono ? fonts.mono : fonts.body,
            },
          ]}
          testID={testID ?? label}
          value={value}
        />
        {suffix ? (
          <AppText tone="muted" variant="small">
            {suffix}
          </AppText>
        ) : null}
        {trailing}
      </View>
      {error ? (
        <AppText tone="owe" variant="small">
          {error}
        </AppText>
      ) : hint ? (
        <AppText tone="muted" variant="small">
          {hint}
        </AppText>
      ) : null}
    </View>
  )
}

export function TextFieldSkeleton({
  label,
  mono = false,
}: {
  label?: DimensionValue
  mono?: boolean
}) {
  return (
    <View style={{ gap: LABEL_GAP }}>
      {label ? <SkeletonText variant="small" width={label} /> : null}
      <SkeletonBlock
        height={mono ? FIELD_HEIGHT_MONO : FIELD_HEIGHT}
        radius={radii.control}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  input: {
    flex: 1,
    fontSize: 16,
    minHeight: 48,
    paddingVertical: 12,
  },
  monoInput: {
    fontSize: 20,
    fontVariant: ["tabular-nums"],
    paddingVertical: 10,
  },
})
