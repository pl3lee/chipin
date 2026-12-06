import { Ionicons } from "@expo/vector-icons"
import type { StyleProp, ViewStyle } from "react-native"
import { Pressable, ScrollView, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { FlowBack } from "@/components/onboarding/flow-back"
import { useTarget } from "@/components/onboarding/target"
import { contentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import {
  choiceDestination,
  introSkip,
  type OnboardingChoice,
} from "@/lib/onboarding"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useFinishOnboarding } from "@/session/onboarding"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const CHOICES: readonly {
  body: string
  icon: "compass-outline" | "people-outline" | "person-add-outline"
  label: string
  value: OnboardingChoice
}[] = [
  {
    body: "A household, a trip, or a couple.",
    icon: "people-outline",
    label: "Create a group",
    value: "group",
  },
  {
    body: "Add someone you split costs with.",
    icon: "person-add-outline",
    label: "Add a friend",
    value: "friend",
  },
  {
    body: "Look at the app first. Both choices stay in it.",
    icon: "compass-outline",
    label: "Look around",
    value: "look",
  },
]

export default function StartScreen() {
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const me = successData(meQuery.data?.data)
  const finish = useFinishOnboarding()
  const target = useTarget()

  const choose = (choice: OnboardingChoice) => {
    finish(me)
    target(choiceDestination(choice))
  }

  const skip = () => {
    finish(me)
    target(introSkip(false))
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <ScrollView
        contentContainerStyle={{
          ...contentColumn,
          flexGrow: 1,
          gap: 20,
          paddingBottom: 32,
          paddingHorizontal: 20,
          paddingTop: 8,
        }}
      >
        <FlowBack onPress={() => target({ kind: "back" })} />

        <View
          style={{
            flexGrow: 1,
            gap: 20,
            justifyContent: "center",
            paddingBottom: 24,
          }}
        >
          <View style={{ gap: 8 }}>
            <AppText variant="display">Start with something</AppText>
            <AppText tone="muted">
              Both take a minute. You can do the other one from the app at any
              time.
            </AppText>
          </View>

          <View style={{ gap: 10 }}>
            {CHOICES.map((choice) => (
              <ChoiceRow
                body={choice.body}
                icon={choice.icon}
                key={choice.value}
                label={choice.label}
                onPress={() => choose(choice.value)}
              />
            ))}
          </View>

          <Button label="Skip" onPress={skip} variant="ghost" />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

function ChoiceRow({
  body,
  icon,
  label,
  onPress,
}: {
  body: string
  icon: "compass-outline" | "people-outline" | "person-add-outline"
  label: string
  onPress: () => void
}) {
  const { colors } = useTheme()
  const style: StyleProp<ViewStyle> = {
    alignItems: "center",
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.control,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 12,
  }

  return (
    <Pressable
      accessibilityHint={body}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [style, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: colors.accentSoft,
          borderRadius: radii.card,
          height: 36,
          justifyContent: "center",
          width: 36,
        }}
      >
        <Ionicons color={colors.accent} name={icon} size={18} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body">{label}</AppText>
        <AppText tone="muted" variant="caption">
          {body}
        </AppText>
      </View>
      <Ionicons color={colors.muted} name="chevron-forward" size={18} />
    </Pressable>
  )
}
