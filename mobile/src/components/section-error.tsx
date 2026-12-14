import { type LoadSection, sectionLoadError } from "@chipin/core/section-error"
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
  section: LoadSection
  onRetry: () => void
  retrying: boolean
}) {
  const { colors } = useTheme()
  const { body, title } = sectionLoadError(section)

  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        alignItems: "center",
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        gap: 6,
        padding: 16,
      }}
    >
      <AppText style={{ textAlign: "center" }} variant="heading">
        {title}
      </AppText>
      {body ? (
        <AppText style={{ textAlign: "center" }} tone="muted" variant="small">
          {body}
        </AppText>
      ) : null}
      <Button
        disabled={retrying}
        label={retrying ? "Retrying…" : "Retry"}
        onPress={onRetry}
        style={{ marginTop: 6, minWidth: 120 }}
        variant="secondary"
      />
    </View>
  )
}
