export const THUMBNAIL_DATA_URI_PREFIX = "data:image/png;base64,"

export type ThumbnailStatus = "failed" | "idle" | "ready" | "rendering"

export type ThumbnailState = {
  key: string
  status: ThumbnailStatus
  uri?: string
}

export const initialThumbnailState: ThumbnailState = {
  key: "",
  status: "idle",
}

export const thumbnailForSource = (
  sourceKey: string | undefined
): ThumbnailState =>
  sourceKey ? { key: sourceKey, status: "rendering" } : initialThumbnailState

export const thumbnailReady = (
  state: ThumbnailState,
  sourceKey: string | undefined,
  base64: string
): ThumbnailState => {
  const data = base64.replace(/\s+/g, "")
  if (
    !sourceKey ||
    state.key !== sourceKey ||
    state.status !== "rendering" ||
    data === ""
  ) {
    return state
  }
  return {
    key: sourceKey,
    status: "ready",
    uri: `${THUMBNAIL_DATA_URI_PREFIX}${data}`,
  }
}

export const thumbnailFailed = (
  state: ThumbnailState,
  sourceKey: string | undefined
): ThumbnailState => {
  if (!sourceKey || state.key !== sourceKey || state.status !== "rendering") {
    return state
  }
  return { key: sourceKey, status: "failed" }
}

export const thumbnailReadyUri = (state: ThumbnailState): string | undefined =>
  state.status === "ready" ? state.uri : undefined
