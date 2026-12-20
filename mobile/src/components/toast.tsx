import { TOAST_MS } from "@chipin/core/toast"
import { Ionicons } from "@expo/vector-icons"
import { usePathname } from "expo-router"
import type { ComponentProps, ReactNode } from "react"
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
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
  persistent?: boolean
  stackActions?: boolean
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

export function useConversionToast() {
  const toast = useToast()
  const owner = useConversionSession()
  return (options: ToastOptions) => toast.show(options, owner)
}

const canUseToast = (owner?: number) =>
  owner === undefined || owner === getConversionSession()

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
  const visible = canUseToast(ordinaryToast?.owner) ? ordinaryToast : null
  const persistent = canUseToast(persistentToast?.owner)
    ? persistentToast
    : null
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dismissingId = useRef<number | null>(null)
  const [moderationNotice, setModerationNotice] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nextId = useRef(1)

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
    if (!canUseToast(toast.owner) || dismissingId.current === toast.id) {
      return false
    }
    dismissingId.current = toast.id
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

  useEffect(() => {
    setVisible((toast) =>
      toast?.owner === undefined || toast.owner === owner ? toast : null
    )
    setPersistent((toast) =>
      toast?.owner === undefined || toast.owner === owner ? toast : null
    )
  }, [owner])

  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current)
      }
      if (dismissTimer.current !== null) {
        clearTimeout(dismissTimer.current)
      }
    },
    []
  )

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = subscribeToModeration((message) => {
      clearTimeout(timeout)
      setModerationNotice(message)
      AccessibilityInfo.announceForAccessibility(message)
      timeout = setTimeout(() => setModerationNotice(null), 8000)
    })
    return () => {
      clearTimeout(timeout)
      unsubscribe()
    }
  }, [])

  const api = useMemo<ToastApi>(() => ({ dismiss, show }), [dismiss, show])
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
      <View style={{ flex: 1 }}>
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
                        flexDirection:
                          notice.persistent || notice.stackActions
                            ? "column"
                            : "row",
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
                          flex:
                            notice.persistent || notice.stackActions
                              ? undefined
                              : 1,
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
                            notice.persistent || notice.stackActions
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
                              accessibilityLabel="Dismiss conversion notice"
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
