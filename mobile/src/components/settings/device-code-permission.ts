export type CameraPermissionSnapshot = {
  canAskAgain: boolean
  granted: boolean
}

export type ScannerPermissionRequestState = {
  permission: CameraPermissionSnapshot | null
  requested: boolean
}

export type ScannerPermissionRequestDecision = {
  request: boolean
  requested: boolean
}

export const scannerPermissionRequest = (
  state: ScannerPermissionRequestState
): ScannerPermissionRequestDecision => {
  if (state.requested || state.permission === null) {
    return { request: false, requested: state.requested }
  }
  return {
    request: !state.permission.granted && state.permission.canAskAgain,
    requested: true,
  }
}
