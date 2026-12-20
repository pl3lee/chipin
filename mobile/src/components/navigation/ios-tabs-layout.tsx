import { NativeTabs } from "expo-router/native-tabs"
import { useMemo } from "react"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { TAB_BAR_HEIGHT } from "@/components/screen"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useAvatarSource } from "@/lib/avatar-source"
import { useTheme } from "@/theme/use-theme"

import {
  AVATAR_ICON_SCALE,
  AVATAR_ICON_SIZE,
  AvatarThumbnailRenderer,
  useCircularAvatarThumbnail,
} from "./avatar-thumbnail"
import { IOS_TAB_SYMBOLS, TAB_LABELS, TAB_ROUTES } from "./tabs"
import { useTabsBadge } from "./use-tabs-badge"

export function IosNativeTabsLayout() {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { badgeValue } = useTabsBadge()
  const meQuery = useGetV1Me()
  const me = successData(meQuery.data?.data)
  const avatarSource = useAvatarSource(me?.avatar_url)
  const avatar = useCircularAvatarThumbnail(avatarSource)

  const contentStyle = useMemo(
    () => ({ paddingBottom: TAB_BAR_HEIGHT + insets.bottom }),
    [insets.bottom]
  )

  return (
    <View style={{ flex: 1 }}>
      <NativeTabs
        badgeBackgroundColor={colors.accent}
        iconColor={{ default: colors.muted, selected: colors.accent }}
        labelStyle={{
          default: { color: colors.muted },
          selected: { color: colors.accent },
        }}
        tintColor={colors.accent}
      >
        <NativeTabs.Trigger contentStyle={contentStyle} name={TAB_ROUTES.home}>
          <NativeTabs.Trigger.Label>
            {TAB_LABELS.index}
          </NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={IOS_TAB_SYMBOLS.home} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger
          contentStyle={contentStyle}
          name={TAB_ROUTES.groups}
        >
          <NativeTabs.Trigger.Label>
            {TAB_LABELS.groups}
          </NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={IOS_TAB_SYMBOLS.groups} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger
          contentStyle={contentStyle}
          name={TAB_ROUTES.friends}
        >
          <NativeTabs.Trigger.Label>
            {TAB_LABELS.friends}
          </NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={IOS_TAB_SYMBOLS.friends} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger
          contentStyle={contentStyle}
          name={TAB_ROUTES.activity}
        >
          <NativeTabs.Trigger.Label>
            {TAB_LABELS.activity}
          </NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={IOS_TAB_SYMBOLS.activity} />
          {badgeValue ? (
            <NativeTabs.Trigger.Badge>{badgeValue}</NativeTabs.Trigger.Badge>
          ) : null}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger
          contentStyle={contentStyle}
          name={TAB_ROUTES.account}
        >
          <NativeTabs.Trigger.Label>
            {TAB_LABELS.settings}
          </NativeTabs.Trigger.Label>
          {avatar.iconUri ? (
            <NativeTabs.Trigger.Icon
              renderingMode="original"
              src={{
                height: AVATAR_ICON_SIZE,
                scale: AVATAR_ICON_SCALE,
                uri: avatar.iconUri,
                width: AVATAR_ICON_SIZE,
              }}
            />
          ) : (
            <NativeTabs.Trigger.Icon sf={IOS_TAB_SYMBOLS.account} />
          )}
        </NativeTabs.Trigger>
      </NativeTabs>
      {avatar.renderSource ? (
        <AvatarThumbnailRenderer
          key={avatar.renderSource.uri ?? "avatar"}
          onFailed={avatar.onFailed}
          onRendered={avatar.onRendered}
          source={avatar.renderSource}
        />
      ) : null}
    </View>
  )
}
