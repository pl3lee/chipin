import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import type { StyleProp, ViewStyle } from "react-native"
import { Pressable, ScrollView, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { useCompleteOnboarding } from "@/components/onboarding/complete"
import { FlowBack } from "@/components/onboarding/flow-back"
import { useTarget } from "@/components/onboarding/target"
import { AppText } from "@/components/text"
import {
  afterComplete,
  choiceDestination,
  introSkip,
  type OnboardingChoice,
} from "@/lib/onboarding"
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
  const complete = useCompleteOnboarding()
  const target = useTarget()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  // Every tap asks the server to finish the flow again, so a choice that failed
  // to reach it is simply a tap to retry.
  const choose = async (choice: OnboardingChoice) => {
    setBusy(true)
    setNotice(null)
    const ok = await complete()
    setBusy(false)
    const outcome = afterComplete("choice", ok, choiceDestination(choice))
    if (outcome.kind === "leave") {
      target(outcome.target)
      return
    }
    setNotice(outcome.notice)
  }

  const skip = async () => {
    setBusy(true)
    setNotice(null)
    const ok = await complete()
    setBusy(false)
    const outcome = afterComplete("skip", ok, introSkip(false))
    if (outcome.kind === "leave") {
      target(outcome.target)
    }
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <ScrollView
        contentContainerStyle={{
          gap: 20,
          paddingBottom: 32,
          paddingHorizontal: 20,
          paddingTop: 8,
        }}
      >
        <FlowBack onPress={() => target({ kind: "back" })} />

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
              disabled={busy}
              icon={choice.icon}
              key={choice.value}
              label={choice.label}
              onPress={() => void choose(choice.value)}
            />
          ))}
        </View>

        {busy ? (
          <AppText role="status" tone="muted" variant="small">
            Opening ChipIn...
          </AppText>
        ) : null}

        {notice ? (
          <AppText role="alert" tone="owe" variant="small">
            {notice}
          </AppText>
        ) : null}

        <Button
          disabled={busy}
          label="Skip"
          onPress={() => void skip()}
          variant="ghost"
        />
      </ScrollView>
    </SafeAreaView>
  )
}

function ChoiceRow({
  body,
  disabled,
  icon,
  label,
  onPress,
}: {
  body: string
  disabled: boolean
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
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        style,
        { opacity: pressed || disabled ? 0.7 : 1 },
      ]}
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
