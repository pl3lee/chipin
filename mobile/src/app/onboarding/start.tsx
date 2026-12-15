import {
  START_ADD_FRIEND_BODY,
  START_ADD_FRIEND_LABEL,
  START_CREATE_GROUP_BODY,
  START_CREATE_GROUP_LABEL,
  START_LOOK_AROUND_BODY,
  START_LOOK_AROUND_LABEL,
  START_WITH_SOMETHING_BODY,
  START_WITH_SOMETHING_TITLE,
} from "@chipin/core/first-run"
import { Ionicons } from "@expo/vector-icons"
import type { StyleProp, ViewStyle } from "react-native"
import { Pressable, View } from "react-native"

import { FlowBack } from "@/components/onboarding/flow-back"
import { useTarget } from "@/components/onboarding/target"
import { Screen } from "@/components/screen"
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
    body: START_CREATE_GROUP_BODY,
    icon: "people-outline",
    label: START_CREATE_GROUP_LABEL,
    value: "group",
  },
  {
    body: START_ADD_FRIEND_BODY,
    icon: "person-add-outline",
    label: START_ADD_FRIEND_LABEL,
    value: "friend",
  },
  {
    body: START_LOOK_AROUND_BODY,
    icon: "compass-outline",
    label: START_LOOK_AROUND_LABEL,
    value: "look",
  },
]

export default function StartScreen() {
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
    <Screen contentStyle={{ paddingTop: 16 }}>
      <FlowBack onPress={() => target({ kind: "back" })} />

      <View style={{ gap: 20 }}>
        <View style={{ gap: 8 }}>
          <AppText variant="display">{START_WITH_SOMETHING_TITLE}</AppText>
          <AppText tone="muted">{START_WITH_SOMETHING_BODY}</AppText>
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

        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={skip}
          style={({ pressed }) => ({
            alignItems: "center",
            alignSelf: "center",
            justifyContent: "center",
            minHeight: 44,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <AppText tone="muted">Skip</AppText>
        </Pressable>
      </View>
    </Screen>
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
