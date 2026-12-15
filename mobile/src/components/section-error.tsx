import type { LoadSection } from "@chipin/core/section-error"
import { sectionLoadError } from "@chipin/core/section-error"
import { View } from "react-native"

import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { Button } from "./button"
import { AppText } from "./text"

export function SectionError({
  onRetry,
  retrying,
  section,
}: {
  onRetry: () => void
  retrying: boolean
  section: LoadSection
}) {
  const { colors } = useTheme()
  const { body, title } = sectionLoadError(section)

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        gap: 6,
        padding: 14,
      }}
    >
      <AppText variant="heading">{title}</AppText>
      {body ? (
        <AppText tone="muted" variant="small">
          {body}
        </AppText>
      ) : null}
      <Button
        disabled={retrying}
        label={retrying ? "Retrying…" : "Retry"}
        onPress={onRetry}
        style={{ alignSelf: "flex-start", marginTop: 6 }}
        variant="secondary"
      />
    </View>
  )
}
