import { useTheme } from "next-themes"
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { type CSSProperties, useSyncExternalStore } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const DESKTOP_QUERY = "(min-width: 1024px)"
const PHONE_OFFSET = { bottom: "calc(8.75rem + env(safe-area-inset-bottom))" }

const subscribeDesktop = (onChange: () => void) => {
  const query = window.matchMedia(DESKTOP_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()
  const isDesktop = useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false
  )

  return (
    <Sonner
      {...props}
      closeButton={false}
      duration={5000}
      mobileOffset={PHONE_OFFSET}
      offset={isDesktop ? { bottom: "1.5rem" } : PHONE_OFFSET}
      position="bottom-right"
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "10px",
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
    />
  )
}

export { Toaster }
