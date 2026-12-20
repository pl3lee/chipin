import { useCallback, useRef, useState } from "react"
import type { ImageURISource } from "react-native"
import { View } from "react-native"
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Image as SvgImage,
} from "react-native-svg"

import {
  type ThumbnailState,
  thumbnailFailed,
  thumbnailForSource,
  thumbnailReady,
  thumbnailReadyUri,
} from "./avatar-thumbnail-state"

export const AVATAR_ICON_SIZE = 28
export const AVATAR_ICON_SCALE = 3
const THUMBNAIL_PIXELS = AVATAR_ICON_SIZE * AVATAR_ICON_SCALE
const CAPTURE_RETRIES = 3
const CAPTURE_RETRY_DELAY_MS = 120
const LOAD_TIMEOUT_MS = 10_000

export const useCircularAvatarThumbnail = (
  source: ImageURISource | undefined
) => {
  const sourceKey = source?.uri
  const stateKey = sourceKey ?? ""
  const [state, setState] = useState<ThumbnailState>(() =>
    thumbnailForSource(sourceKey)
  )

  if (state.key !== stateKey) {
    setState(thumbnailForSource(sourceKey))
  }

  const onRendered = useCallback(
    (base64: string) => {
      setState((current) => thumbnailReady(current, sourceKey, base64))
    },
    [sourceKey]
  )

  const onFailed = useCallback(() => {
    setState((current) => thumbnailFailed(current, sourceKey))
  }, [sourceKey])

  const current = state.key === stateKey ? state : thumbnailForSource(sourceKey)

  return {
    iconUri: thumbnailReadyUri(current),
    onFailed,
    onRendered,
    renderSource: source && current.status === "rendering" ? source : undefined,
  }
}

export function AvatarThumbnailRenderer({
  onFailed,
  onRendered,
  source,
}: {
  onFailed: () => void
  onRendered: (base64: string) => void
  source: ImageURISource
}) {
  const svgRef = useRef<Svg | null>(null)
  const finished = useRef(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  const clearTimers = useCallback(() => {
    for (const timer of timers.current) {
      clearTimeout(timer)
    }
    timers.current = []
  }, [])

  const capture = useCallback(
    (attempt: number) => {
      if (finished.current) {
        return
      }
      const svg = svgRef.current
      if (!svg) {
        return
      }
      svg.toDataURL(
        (base64) => {
          if (finished.current) {
            return
          }
          if (base64) {
            finished.current = true
            clearTimers()
            onRendered(base64)
            return
          }
          if (attempt < CAPTURE_RETRIES) {
            const timer = setTimeout(
              () => capture(attempt + 1),
              CAPTURE_RETRY_DELAY_MS
            )
            timers.current.push(timer)
            return
          }
          finished.current = true
          onFailed()
        },
        { height: THUMBNAIL_PIXELS, width: THUMBNAIL_PIXELS }
      )
    },
    [clearTimers, onFailed, onRendered]
  )

  const attachSvg = useCallback(
    (node: Svg | null) => {
      svgRef.current = node
      clearTimers()
      if (node === null) {
        finished.current = true
        return
      }
      finished.current = false
      const timeout = setTimeout(() => {
        if (!finished.current) {
          finished.current = true
          onFailed()
        }
      }, LOAD_TIMEOUT_MS)
      timers.current.push(timeout)
    },
    [clearTimers, onFailed]
  )

  return (
    <View
      accessibilityElementsHidden
      collapsable={false}
      importantForAccessibility="no"
      pointerEvents="none"
      style={{
        height: THUMBNAIL_PIXELS,
        left: -THUMBNAIL_PIXELS - 16,
        opacity: 0,
        position: "absolute",
        top: 0,
        width: THUMBNAIL_PIXELS,
      }}
    >
      <Svg
        height={THUMBNAIL_PIXELS}
        ref={attachSvg}
        viewBox={`0 0 ${THUMBNAIL_PIXELS} ${THUMBNAIL_PIXELS}`}
        width={THUMBNAIL_PIXELS}
      >
        <Defs>
          <ClipPath id="chipin-avatar-clip">
            <Circle
              cx={THUMBNAIL_PIXELS / 2}
              cy={THUMBNAIL_PIXELS / 2}
              r={THUMBNAIL_PIXELS / 2}
            />
          </ClipPath>
        </Defs>
        <G clipPath="url(#chipin-avatar-clip)">
          <SvgImage
            height={THUMBNAIL_PIXELS}
            href={source}
            onLoad={() => {
              const timer = setTimeout(() => capture(0), 50)
              timers.current.push(timer)
            }}
            preserveAspectRatio="xMidYMid slice"
            width={THUMBNAIL_PIXELS}
            x={0}
            y={0}
          />
        </G>
      </Svg>
    </View>
  )
}
