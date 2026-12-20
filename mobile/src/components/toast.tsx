import { TOAST_MS } from "@chipin/core/toast"
import { Ionicons } from "@expo/vector-icons"
import { usePathname } from "expo-router"
import type { ComponentProps, ComponentRef, ReactNode } from "react"
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { AccessibilityInfo, Pressable, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { isTabRoute, TAB_BAR_HEIGHT } from "@/components/screen"
import {
  getConversionSession,
  useConversionSession,
} from "@/lib/conversion-session"
import { subscribeToModeration } from "@/lib/moderation-notice"
import { palettes, radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { AppText } from "./text"

export type ToastAction = {
  icon?: ComponentProps<typeof Ionicons>["name"]
  label: string
  onPress: () => void
}

export type ToastOptions = {
  actions?: readonly ToastAction[]
  /** Money drawn in the money face between `message` and `amountSuffix`. */
  amount?: string
  /** Text after the money, such as " in Trip now". */
  amountSuffix?: string
  check?: boolean
  message: string
  persistent?: "payment" | "conversion"
}

export type ToastApi = {
  dismiss: () => void
  show: (options: ToastOptions, owner?: number) => void
}

type VisibleToast = ToastOptions & {
  id: number
  dismissing?: boolean
  owner?: number
}

const ToastContext = createContext<ToastApi | null>(null)

const AUTO_HIDE_MS = TOAST_MS
const DISMISS_TOUCH_GUARD_MS = 250

export function useToast(): ToastApi {
  const toast = useContext(ToastContext)
  if (toast === null) {
    throw new Error("useToast needs a ToastProvider around its screen.")
  }
  return toast
}

export function useSessionToast() {
  const toast = useToast()
  const owner = useConversionSession()
  return (options: ToastOptions) => toast.show(options, owner)
}

const canUseToast = (owner?: number) =>
  owner === undefined || owner === getConversionSession()

const MODERATION_NOTICE_MS = 8000

const createModerationStore = () => {
  let notice: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let unsubscribeSource: (() => void) | null = null
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) {
      listener()
    }
  }

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  return {
    getSnapshot: () => notice,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      if (unsubscribeSource === null) {
        unsubscribeSource = subscribeToModeration((message) => {
          notice = message
          clearTimer()
          AccessibilityInfo.announceForAccessibility(message)
          notify()
          timer = setTimeout(() => {
            timer = null
            notice = null
            notify()
          }, MODERATION_NOTICE_MS)
        })
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          clearTimer()
          unsubscribeSource?.()
          unsubscribeSource = null
          notice = null
        }
      }
    },
  }
}

const getNoModerationNotice = () => null

// The toast sits on `ink`, so the check needs the green of the other palette.
const checkOnInk = (scheme: "dark" | "light"): string =>
  scheme === "dark" ? palettes.light.owed : palettes.dark.owed

export function ToastProvider({ children }: { children: ReactNode }) {
  const { colors, scheme } = useTheme()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const onTabs = isTabRoute(pathname)
  const owner = useConversionSession()
  const [ordinaryToast, setVisible] = useState<VisibleToast | null>(null)
  const [persistentToast, setPersistent] = useState<VisibleToast | null>(null)
  const [seenOwner, setSeenOwner] = useState(owner)
  const [moderationStore] = useState(createModerationStore)
  const moderationNotice = useSyncExternalStore(
    moderationStore.subscribe,
    moderationStore.getSnapshot,
    getNoModerationNotice
  )
  const visible = canUseToast(ordinaryToast?.owner) ? ordinaryToast : null
  const persistent = canUseToast(persistentToast?.owner)
    ? persistentToast
    : null
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activePersistentId = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nextId = useRef(1)

  const clearTimers = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (dismissTimer.current !== null) {
      clearTimeout(dismissTimer.current)
      dismissTimer.current = null
    }
  }, [])
  const attachRoot = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      if (node === null) {
        clearTimers()
      }
    },
    [clearTimers]
  )

  const dismiss = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    setVisible(null)
  }, [])

  const show = useCallback((options: ToastOptions, owner?: number) => {
    if (!canUseToast(owner)) {
      return
    }
    const id = nextId.current
    nextId.current += 1
    if (options.persistent) {
      activePersistentId.current = id
      setPersistent({ ...options, id, owner })
    } else {
      if (timer.current !== null) {
        clearTimeout(timer.current)
      }
      setVisible({ ...options, id, owner })
      timer.current = setTimeout(() => {
        timer.current = null
        setVisible((current) => (current?.id === id ? null : current))
      }, AUTO_HIDE_MS)
    }
    AccessibilityInfo.announceForAccessibility(
      options.message + (options.amount ?? "") + (options.amountSuffix ?? "")
    )
  }, [])

  const dismissPersistent = (toast: VisibleToast) => {
    if (!canUseToast(toast.owner) || activePersistentId.current !== toast.id) {
      return false
    }
    activePersistentId.current = null
    if (dismissTimer.current !== null) {
      clearTimeout(dismissTimer.current)
    }
    setPersistent({ ...toast, dismissing: true })
    dismissTimer.current = setTimeout(() => {
      dismissTimer.current = null
      setPersistent((current) => (current?.id === toast.id ? null : current))
    }, DISMISS_TOUCH_GUARD_MS)
    return true
  }

  const runAction = (toast: VisibleToast, action: ToastAction) => {
    if (!canUseToast(toast.owner)) {
      return
    }
    if (toast.persistent) {
      if (!dismissPersistent(toast)) {
        return
      }
    } else {
      dismiss()
    }
    action.onPress()
  }

  const api = useMemo<ToastApi>(() => ({ dismiss, show }), [dismiss, show])

  if (seenOwner !== owner) {
    setSeenOwner(owner)
    setVisible((toast) =>
      toast?.owner === undefined || toast.owner === owner ? toast : null
    )
    setPersistent((toast) =>
      toast?.owner === undefined || toast.owner === owner ? toast : null
    )
  }
  const bottom = insets.bottom + 12 + (onTabs ? TAB_BAR_HEIGHT : 0)
  const moderation = moderationNotice ? (
    <View
      style={{
        backgroundColor: colors.ink,
        borderRadius: radii.card,
        marginTop: 6,
        maxWidth: 640,
        width: "100%",
        paddingHorizontal: 14,
        paddingVertical: 10,
      }}
    >
      <AppText tone="inverse" variant="small">
        {moderationNotice}
      </AppText>
    </View>
  ) : null

  return (
    <ToastContext.Provider value={api}>
      <View ref={attachRoot} style={{ flex: 1 }}>
        {children}
        {visible || persistent || moderationNotice ? (
          <View
            pointerEvents="box-none"
            style={{
              alignItems: "center",
              bottom,
              left: 0,
              paddingHorizontal: 20,
              position: "absolute",
              right: 0,
            }}
          >
            {[visible, persistent].map((notice) =>
              notice ? (
                <Fragment key={notice.id}>
                  {notice.persistent ? moderation : null}
                  <View
                    accessibilityElementsHidden={notice.dismissing}
                    collapsable={false}
                    importantForAccessibility={
                      notice.dismissing ? "no-hide-descendants" : undefined
                    }
                    onStartShouldSetResponder={
                      notice.dismissing ? () => true : undefined
                    }
                    pointerEvents={notice.dismissing ? "box-only" : "auto"}
                    style={{
                      maxWidth: 640,
                      width: "100%",
                    }}
                    testID={notice.dismissing ? undefined : "toast"}
                  >
                    <View
                      style={{
                        alignItems: "center",
                        backgroundColor: colors.ink,
                        borderRadius: radii.card,
                        flexDirection: notice.persistent ? "column" : "row",
                        gap: 12,
                        opacity: notice.dismissing ? 0 : 1,
                        paddingHorizontal: 14,
                        paddingVertical: 6,
                      }}
                    >
                      {notice.check ? (
                        <Ionicons
                          color={checkOnInk(scheme)}
                          name="checkmark"
                          size={20}
                        />
                      ) : null}
                      <AppText
                        style={{
                          flexShrink: 1,
                          flex: notice.persistent ? undefined : 1,
                          lineHeight: 20,
                          paddingVertical: 8,
                        }}
                        tone="inverse"
                        variant="small"
                      >
                        {notice.message}
                        {notice.amount ? (
                          <AppText tone="inverse" variant="money">
                            {notice.amount}
                          </AppText>
                        ) : null}
                        {notice.amountSuffix ?? ""}
                      </AppText>
                      {notice.persistent || notice.actions?.length ? (
                        <View
                          style={
                            notice.persistent
                              ? {
                                  flexDirection: "row",
                                  flexWrap: "wrap",
                                  justifyContent: "center",
                                }
                              : { flexDirection: "row", gap: 12 }
                          }
                        >
                          {(notice.actions ?? []).map((action) => (
                            <Pressable
                              accessibilityLabel={action.label}
                              accessibilityRole="button"
                              hitSlop={8}
                              key={action.label}
                              onPress={() => runAction(notice, action)}
                              style={({ pressed }) => ({
                                justifyContent: "center",
                                minHeight: 44,
                                opacity: pressed ? 0.6 : 1,
                                paddingHorizontal: 8,
                              })}
                            >
                              <View
                                style={{
                                  alignItems: "center",
                                  flexDirection: "row",
                                  gap: 6,
                                }}
                              >
                                {action.icon ? (
                                  <Ionicons
                                    color={colors.inverse}
                                    name={action.icon}
                                    size={18}
                                  />
                                ) : null}
                                <AppText tone="inverse" variant="heading">
                                  {action.label}
                                </AppText>
                              </View>
                            </Pressable>
                          ))}
                          {notice.persistent ? (
                            <Pressable
                              accessibilityLabel={`Dismiss ${notice.persistent} notice`}
                              accessibilityRole="button"
                              onPress={() => dismissPersistent(notice)}
                              style={({ pressed }) => ({
                                alignItems: "center",
                                justifyContent: "center",
                                minHeight: 44,
                                minWidth: 44,
                                opacity: pressed ? 0.6 : 1,
                              })}
                            >
                              <Ionicons
                                color={colors.inverse}
                                name="close"
                                size={20}
                              />
                            </Pressable>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  </View>
                </Fragment>
              ) : null
            )}
            {persistent ? null : moderation}
          </View>
        ) : null}
      </View>
    </ToastContext.Provider>
  )
}
