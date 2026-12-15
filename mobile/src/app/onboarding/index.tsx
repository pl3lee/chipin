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

import { BrandMark } from "@/components/brand-mark"
import { Button } from "@/components/button"
import { useTarget } from "@/components/onboarding/target"
import { contentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import {
  introNext,
  introSkip,
  ONBOARDING_INTRO_PAGES,
  type OnboardingIntroPage,
} from "@/lib/onboarding"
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
              gap: 24,
              justifyContent: "center",
              paddingBottom: 24,
              paddingHorizontal: 24,
              paddingTop: 48,
            }}
            importantForAccessibility={
              index === page ? "auto" : "no-hide-descendants"
            }
            key={introPage.title}
            style={{ width }}
          >
            <ReceiptIllustration page={introPage} />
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
          style={{ flexDirection: "row", gap: 10, justifyContent: "center" }}
        >
          {ONBOARDING_INTRO_PAGES.map((introPage, index) => (
            <View
              key={introPage.title}
              style={{
                backgroundColor: index === page ? colors.accent : colors.muted,
                borderRadius: 4,
                height: 8,
                opacity: index === page ? 1 : 0.4,
                width: index === page ? 24 : 8,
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

function ReceiptIllustration({ page }: { page: OnboardingIntroPage }) {
  const { colors } = useTheme()
  const lines = [
    { amount: "$40.00", label: "Taxi home" },
    { amount: "$18.50", label: "Groceries" },
    { amount: "$120.00", label: "Dinner" },
  ]

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        alignSelf: "flex-start",
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        gap: 16,
        padding: 20,
        width: 248,
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.accent,
            borderRadius: 12,
            height: 48,
            justifyContent: "center",
            width: 48,
          }}
        >
          <BrandMark color={colors.onAccent} height={28} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="heading">ChipIn</AppText>
          <AppText tone="muted" variant="small">
            Receipt
          </AppText>
        </View>
      </View>
      <View
        style={{
          borderColor: colors.border,
          borderStyle: "dashed",
          borderTopWidth: 1,
        }}
      />
      <View style={{ gap: 8 }}>
        {lines.map((line) => (
          <View
            key={line.label}
            style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
          >
            <AppText style={{ flex: 1 }} tone="muted" variant="small">
              {line.label}
            </AppText>
            <AppText variant="money">{line.amount}</AppText>
          </View>
        ))}
      </View>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.accentSoft,
            borderRadius: 12,
            height: 52,
            justifyContent: "center",
            width: 52,
          }}
        >
          <Ionicons color={colors.accent} name={page.icon} size={26} />
        </View>
        <AppText style={{ flex: 1 }} variant="small">
          {page.title}
        </AppText>
      </View>
    </View>
  )
}
