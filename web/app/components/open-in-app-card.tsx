import { useSyncExternalStore } from "react"
import { buttonVariants } from "~/components/ui/button"
import { Card, CardContent } from "~/components/ui/card"
import {
  APP_STORE_URL,
  detectAppPlatform,
  inviteAppLink,
} from "~/lib/open-in-app"
import { cn } from "~/lib/utils"

export type OpenInAppCardProps = {
  className?: string
  token: string
}

const subscribe = () => () => undefined
const getServerLink = () => ""

const appLink = (token: string): string => {
  const platform = detectAppPlatform(
    navigator.userAgent,
    navigator.maxTouchPoints
  )
  return platform
    ? `${platform}|${inviteAppLink(token, window.location.origin)}`
    : ""
}

export function OpenInAppCard({ className, token }: OpenInAppCardProps) {
  const linkKey = useSyncExternalStore(
    subscribe,
    () => appLink(token),
    getServerLink
  )
  const separator = linkKey.indexOf("|")
  const platform = linkKey.slice(0, separator)
  if (platform !== "ios" && platform !== "android") {
    return null
  }
  const link = {
    href: linkKey.slice(separator + 1),
    platform,
  }

  return (
    <Card className={cn("gap-3 py-4", className)} size="sm">
      <CardContent className="flex flex-col gap-2">
        <p className="text-muted-foreground text-sm">Have the ChipIn app?</p>
        <a
          className={buttonVariants({
            className:
              "h-auto min-h-11 w-full whitespace-normal py-2 text-center",
            variant: "outline",
          })}
          href={link.href}
        >
          Open in the ChipIn app
        </a>
        {link.platform === "ios" ? (
          <a
            className="self-center text-muted-foreground text-xs underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline"
            href={APP_STORE_URL}
          >
            Get ChipIn on the App Store
          </a>
        ) : null}
      </CardContent>
    </Card>
  )
}
