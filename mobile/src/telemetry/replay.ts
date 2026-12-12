import { useSyncExternalStore } from "react"

// isReplayRouteAllowed is the whole replay surface: the signed-in home tab and
// the main Settings tab. Every other route (auth, editors, invites, receipts,
// settle-up, sub-settings) and any open modal stops recording.
export const isReplayRouteAllowed = (
  pathname: string | null,
  opts: { modalOpen: boolean; signedIn: boolean }
): boolean => {
  if (!opts.signedIn || opts.modalOpen || pathname === null) {
    return false
  }
  return pathname === "/" || pathname === "/settings"
}

export const formatSampleRate = (rate: number): string => {
  if (!Number.isFinite(rate) || rate <= 0) {
    return "0%"
  }
  const percent = Math.min(100, rate * 100)
  const rounded = Number.parseFloat(percent.toFixed(2))
  return `${rounded}%`
}

let modalCount = 0
const modalListeners = new Set<() => void>()

const emitModal = (): void => {
  for (const listener of modalListeners) {
    listener()
  }
}

export const noteModalOpened = (): void => {
  modalCount += 1
  emitModal()
}

export const noteModalClosed = (): void => {
  if (modalCount > 0) {
    modalCount -= 1
  }
  emitModal()
}

export const isModalOpen = (): boolean => modalCount > 0

const subscribeModal = (listener: () => void): (() => void) => {
  modalListeners.add(listener)
  return () => {
    modalListeners.delete(listener)
  }
}

export const useModalOpen = (): boolean =>
  useSyncExternalStore(subscribeModal, isModalOpen, () => false)
