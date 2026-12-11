export type PushPermissionState = "denied" | "granted" | "undetermined"

export const shouldAskPermission = (status: string): boolean =>
  status === "undetermined"
