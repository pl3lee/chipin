import * as Clipboard from "expo-clipboard"
import { type ComponentRef, useCallback, useRef, useState } from "react"
import { Pressable } from "react-native"

import { AppText } from "@/components/text"

type CopyStatus = "copied" | "failed" | "idle"

export function CopyButton({
  accessibilityLabel,
  label = "Copy",
  successLabel = "Copied",
  value,
}: {
  accessibilityLabel?: string
  label?: string
  successLabel?: string
  value: string
}) {
  const [status, setStatus] = useState<CopyStatus>("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const releaseTimer = useCallback(
    (node: ComponentRef<typeof Pressable> | null) => {
      if (node === null && timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
    },
    []
  )

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(value)
      setStatus("copied")
    } catch {
      setStatus("failed")
    }

    if (timer.current) {
      clearTimeout(timer.current)
    }
    timer.current = setTimeout(() => setStatus("idle"), 1600)
  }

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      hitSlop={8}
      onPress={() => void copy()}
      ref={releaseTimer}
      style={({ pressed }) => ({
        justifyContent: "center",
        minHeight: 44,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <AppText tone={status === "failed" ? "owe" : "accent"} variant="small">
        {status === "copied"
          ? successLabel
          : status === "failed"
            ? "Could not copy"
            : label}
      </AppText>
    </Pressable>
  )
}
