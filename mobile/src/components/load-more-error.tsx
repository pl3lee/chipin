import { LOAD_MORE_ERROR } from "@chipin/core/section-error"
import { View } from "react-native"

import { Button } from "./button"
import { AppText } from "./text"

export function LoadMoreError({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={{ alignItems: "center", gap: 10, paddingVertical: 18 }}>
      <AppText tone="muted" variant="small">
        {LOAD_MORE_ERROR}
      </AppText>
      <Button label="Retry" onPress={onRetry} variant="secondary" />
    </View>
  )
}
