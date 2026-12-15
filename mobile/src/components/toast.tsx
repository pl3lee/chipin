import { TOAST_MS } from "@chipin/core/toast"
import { Ionicons } from "@expo/vector-icons"
import { usePathname } from "expo-router"
import type { ComponentProps, ReactNode } from "react"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { AccessibilityInfo, Pressable, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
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
}

export type ToastApi = {
  dismiss: () => void
  show: (options: ToastOptions) => void
}

type VisibleToast = ToastOptions & { id: number }

const ToastContext = createContext<ToastApi | null>(null)

const AUTO_HIDE_MS = TOAST_MS
const TAB_BAR_HEIGHT = 49
const TAB_ROUTES: ReadonlySet<string> = new Set([
  "/",
  "/activity",
  "/friends",
  "/groups",
  "/settings",
])

export function useToast(): ToastApi {
  const toast = useContext(ToastContext)
  if (toast === null) {
    throw new Error("useToast needs a ToastProvider around its screen.")
  }
  return toast
}

// The toast sits on `ink`, so the check needs the green of the other palette.
const checkOnInk = (scheme: "dark" | "light"): string =>
  scheme === "dark" ? palettes.light.owed : palettes.dark.owed

export function ToastProvider({ children }: { children: ReactNode }) {
  const { colors, scheme } = useTheme()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const onTabs = TAB_ROUTES.has(pathname)
  const [visible, setVisible] = useState<VisibleToast | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nextId = useRef(1)

  const dismiss = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    setVisible(null)
  }, [])

  const show = useCallback((options: ToastOptions) => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
    }
    const id = nextId.current
    nextId.current += 1
    setVisible({ ...options, id })
    AccessibilityInfo.announceForAccessibility(
      options.message + (options.amount ?? "") + (options.amountSuffix ?? "")
    )
    timer.current = setTimeout(() => {
      timer.current = null
      setVisible((current) => (current?.id === id ? null : current))
    }, AUTO_HIDE_MS)
  }, [])

  const runAction = (action: ToastAction) => {
    dismiss()
    action.onPress()
  }

  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current)
      }
    },
    []
  )

  const api = useMemo<ToastApi>(() => ({ dismiss, show }), [dismiss, show])
  const bottom = insets.bottom + 12 + (onTabs ? TAB_BAR_HEIGHT : 0)

  return (
    <ToastContext.Provider value={api}>
      <View style={{ flex: 1 }}>
        {children}
        {visible ? (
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
            <View
              collapsable={false}
              style={{
                alignItems: "center",
                backgroundColor: colors.ink,
                borderRadius: radii.card,
                flexDirection: "row",
                gap: 12,
                maxWidth: 640,
                paddingHorizontal: 14,
                paddingVertical: 6,
                width: "100%",
              }}
              testID="toast"
            >
              {visible.check ? (
                <Ionicons
                  color={checkOnInk(scheme)}
                  name="checkmark"
                  size={20}
                />
              ) : null}
              <AppText
                style={{ flex: 1, lineHeight: 20, paddingVertical: 8 }}
                tone="inverse"
                variant="small"
              >
                {visible.message}
                {visible.amount ? (
                  <AppText tone="inverse" variant="money">
                    {visible.amount}
                  </AppText>
                ) : null}
                {visible.amountSuffix ?? ""}
              </AppText>
              {(visible.actions ?? []).map((action) => (
                <Pressable
                  accessibilityLabel={action.label}
                  accessibilityRole="button"
                  hitSlop={8}
                  key={action.label}
                  onPress={() => runAction(action)}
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
            </View>
          </View>
        ) : null}
      </View>
    </ToastContext.Provider>
  )
}
