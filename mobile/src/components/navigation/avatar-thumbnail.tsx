import { File, Paths } from "expo-file-system"
import { useCallback, useEffect, useRef, useState } from "react"
import type { ImageURISource } from "react-native"
import { View } from "react-native"
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Image as SvgImage,
} from "react-native-svg"

export const AVATAR_ICON_SIZE = 28
export const AVATAR_ICON_SCALE = 3
const THUMBNAIL_PIXELS = AVATAR_ICON_SIZE * AVATAR_ICON_SCALE
const CAPTURE_RETRIES = 3
const CAPTURE_RETRY_DELAY_MS = 120
const LOAD_TIMEOUT_MS = 10_000

type ThumbnailStatus = "failed" | "idle" | "ready" | "rendering"

type ThumbnailState = {
  key: string
  status: ThumbnailStatus
  uri?: string
}

const cacheKey = (url: string): string => {
  let hash = 0x811c9dc5
  for (let index = 0; index < url.length; index += 1) {
    hash ^= url.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

const thumbnailFile = (url: string) =>
  new File(Paths.cache, `chipin-avatar-${cacheKey(url)}.png`)

export const useCircularAvatarThumbnail = (
  source: ImageURISource | undefined
) => {
  const url = source?.uri
  const [state, setState] = useState<ThumbnailState>({
    key: "",
    status: "idle",
  })

  useEffect(() => {
    if (!url) {
      setState({ key: "", status: "idle" })
      return
    }
    const file = thumbnailFile(url)
    if (file.exists) {
      setState({ key: url, status: "ready", uri: file.uri })
      return
    }
    setState({ key: url, status: "rendering" })
  }, [url])

  const onRendered = useCallback(
    (base64: string) => {
      if (!url) {
        return
      }
      const file = thumbnailFile(url)
      void (async () => {
        try {
          file.create({ overwrite: true })
          await file.write(base64, { encoding: "base64" })
          setState((current) =>
            current.key === url
              ? { key: url, status: "ready", uri: file.uri }
              : current
          )
        } catch {
          setState((current) =>
            current.key === url ? { key: url, status: "failed" } : current
          )
        }
      })()
    },
    [url]
  )

  const onFailed = useCallback(() => {
    if (!url) {
      return
    }
    setState((current) =>
      current.key === url ? { key: url, status: "failed" } : current
    )
  }, [url])

  const current: ThumbnailState =
    state.key === url ? state : { key: url ?? "", status: "idle" }

  return {
    iconUri: current.status === "ready" ? current.uri : undefined,
    onFailed,
    onRendered,
    renderSource: url && current.status === "rendering" ? source : undefined,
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
  const svgRef = useRef<Svg>(null)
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

  useEffect(() => {
    finished.current = false
    const timeout = setTimeout(() => {
      if (!finished.current) {
        finished.current = true
        onFailed()
      }
    }, LOAD_TIMEOUT_MS)
    timers.current.push(timeout)
    return () => {
      finished.current = true
      clearTimers()
    }
  }, [clearTimers, onFailed])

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
        ref={svgRef}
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
