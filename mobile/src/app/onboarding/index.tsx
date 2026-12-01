import { Ionicons } from "@expo/vector-icons"
import { useLocalSearchParams } from "expo-router"
import type { ComponentRef } from "react"
import { useEffect, useRef, useState } from "react"
import {
  BackHandler,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { useCompleteOnboarding } from "@/components/onboarding/complete"
import { useTarget } from "@/components/onboarding/target"
import { AppText } from "@/components/text"
import { introNext, introSkip, ONBOARDING_INTRO_PAGES } from "@/lib/onboarding"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export default function IntroScreen() {
  const params = useLocalSearchParams<{ replay?: string }>()
  const replay = params.replay === "1"
  const { colors } = useTheme()
  const { width } = useWindowDimensions()
  const complete = useCompleteOnboarding()
  const target = useTarget()
  const pager = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)

  const last = page === ONBOARDING_INTRO_PAGES.length - 1

  // Leaving through Skip or the phone's back button finishes the flow, whatever
  // the answer: a person is never held on an introduction they walked away from,
  // and a completion that failed shows the flow again next launch.
  const leave = async () => {
    if (replay) {
      target(introSkip(true))
      return
    }
    setBusy(true)
    await complete()
    setBusy(false)
    target(introSkip(false))
  }
  const leaveRef = useRef(leave)
  leaveRef.current = leave

  useEffect(() => {
    if (replay) {
      return
    }
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        void leaveRef.current()
        return true
      }
    )
    return () => subscription.remove()
  }, [replay])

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
        accessibilityLabel="Introduction"
        horizontal
        onMomentumScrollEnd={(event) => {
          setPage(Math.round(event.nativeEvent.contentOffset.x / width))
        }}
        pagingEnabled
        ref={pager}
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
      >
        {ONBOARDING_INTRO_PAGES.map((introPage) => (
          <View
            key={introPage.title}
            style={{
              gap: 16,
              justifyContent: "center",
              paddingHorizontal: 24,
              width,
            }}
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
          </View>
        ))}
      </ScrollView>

      <View style={{ gap: 16, paddingBottom: 12, paddingHorizontal: 20 }}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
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
            loading={busy}
            onPress={next}
            style={{ flex: 1 }}
          />
          <Button
            disabled={busy}
            label="Skip"
            onPress={() => void leave()}
            variant="ghost"
          />
        </View>
      </View>
    </SafeAreaView>
  )
}
