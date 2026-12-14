const ACTIVITY_HREF = "/(tabs)/activity"
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROUTE_PATTERN = /^\/(expense|friend|group)\/([^/]+)$/

export const pushHref = (path: unknown): string | null => {
  if (typeof path !== "string") {
    return null
  }
  if (path === "/activity") {
    return ACTIVITY_HREF
  }

  const match = ROUTE_PATTERN.exec(path)
  const kind = match?.[1]
  const id = match?.[2]
  if (kind === undefined || id === undefined || !UUID_PATTERN.test(id)) {
    return null
  }

  return `/${kind}/${id}`
}

/** Answers whether the current pathname is the destination a kept push path opens. */
export const pushPathMatches = (pathname: string, href: string): boolean => {
  if (href === ACTIVITY_HREF) {
    return pathname === "/activity" || pathname === ACTIVITY_HREF
  }
  return pathname === href
}

export type PendingPushPath = { path: string; storedAt: number }

/** Answers whether a kept path may clear: on its destination, after a person answer fetched since it was stored. */
export const pushPathAcked = (
  pathname: string,
  meUpdatedAt: number,
  pending: PendingPushPath
): boolean =>
  meUpdatedAt >= pending.storedAt && pushPathMatches(pathname, pending.path)
