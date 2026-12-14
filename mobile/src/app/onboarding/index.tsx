import { Ionicons } from "@expo/vector-icons"
import { useFocusEffect, useLocalSearchParams } from "expo-router"
import type { ComponentRef } from "react"
import { useCallback, useRef, useState } from "react"
import {
  BackHandler,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { useTarget } from "@/components/onboarding/target"
import { contentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { introNext, introSkip, ONBOARDING_INTRO_PAGES } from "@/lib/onboarding"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useFinishOnboarding } from "@/session/onboarding"
import { markPendingSetupSkip, recordSetupSkipped } from "@/session/store"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export default function IntroScreen() {
  const params = useLocalSearchParams<{ replay?: string }>()
  const replay = params.replay === "1"
  const { colors } = useTheme()
  const { width } = useWindowDimensions()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const me = successData(meQuery.data?.data)
  const finish = useFinishOnboarding()
  const target = useTarget()
  const pager = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const [page, setPage] = useState(0)
  const pageRef = useRef(page)
  pageRef.current = page

  const last = page === ONBOARDING_INTRO_PAGES.length - 1

  const leave = () => {
    if (!replay) {
      finish(me)
      if (me !== null) {
        recordSetupSkipped(me.id)
      } else {
        markPendingSetupSkip()
      }
    }
    target(introSkip(replay))
  }

  const goBack = () => {
    const previous = Math.max(0, pageRef.current - 1)
    pager.current?.scrollTo({ animated: true, x: width * previous })
    setPage(previous)
  }
  const backRef = useRef(goBack)
  backRef.current = goBack

  useFocusEffect(
    useCallback(() => {
      if (replay) {
        return undefined
      }
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          if (pageRef.current > 0) {
            backRef.current()
            return true
          }
          // The introduction is the app's root, so back on page one leaves it.
          BackHandler.exitApp()
          return true
        }
      )
      return () => subscription.remove()
    }, [replay])
  )

  const next = () => {
    if (!last) {
      pager.current?.scrollTo({ animated: true, x: width * (page + 1) })
      setPage(page + 1)
      return
    }
    target(introNext(replay))
  }

  return (
    <SafeAreaView
      edges={["top", "bottom", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <ScrollView
        accessibilityLabel={`Introduction, page ${page + 1} of ${ONBOARDING_INTRO_PAGES.length}`}
        horizontal
        onMomentumScrollEnd={(event) => {
          setPage(Math.round(event.nativeEvent.contentOffset.x / width))
        }}
        pagingEnabled
        ref={pager}
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
      >
        {ONBOARDING_INTRO_PAGES.map((introPage, index) => (
          <ScrollView
            accessibilityElementsHidden={index !== page}
            contentContainerStyle={{
              ...contentColumn,
              flexGrow: 1,
              gap: 16,
              justifyContent: "center",
              paddingHorizontal: 24,
              paddingVertical: 16,
            }}
            importantForAccessibility={
              index === page ? "auto" : "no-hide-descendants"
            }
            key={introPage.title}
            style={{ width }}
          >
            <View
              style={{
                alignItems: "center",
                backgroundColor: colors.accentSoft,
                borderRadius: radii.card,
                height: 56,
                justifyContent: "center",
                width: 56,
              }}
            >
              <Ionicons color={colors.accent} name={introPage.icon} size={26} />
            </View>
            <AppText variant="display">{introPage.title}</AppText>
            <AppText tone="muted">{introPage.body}</AppText>
          </ScrollView>
        ))}
      </ScrollView>

      <View
        style={[
          contentColumn,
          { gap: 16, paddingBottom: 12, paddingHorizontal: 20 },
        ]}
      >
        <View
          accessibilityLabel={`${page + 1} of ${ONBOARDING_INTRO_PAGES.length}`}
          accessible
          style={{ flexDirection: "row", gap: 8, justifyContent: "center" }}
        >
          {ONBOARDING_INTRO_PAGES.map((introPage, index) => (
            <View
              key={introPage.title}
              style={{
                backgroundColor: index === page ? colors.accent : colors.border,
                borderRadius: 4,
                height: 8,
                width: index === page ? 20 : 8,
              }}
            />
          ))}
        </View>

        <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
          <Button
            label={last ? "Get started" : "Next"}
            onPress={next}
            style={{ flex: 1 }}
          />
          <Button label="Skip" onPress={leave} variant="ghost" />
        </View>
      </View>
    </SafeAreaView>
  )
}
