import type {
  ConvertedBalancesBody,
  MoneyBody,
  Person,
} from "@chipin/core/generated/model"
import { personAccessibleName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Platform, Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { SkeletonCircle } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useStackedRows } from "@/theme/layout"
import { useTheme } from "@/theme/use-theme"

import {
  CompactBalance,
  CompactBalanceSkeleton,
  compactBalanceFor,
} from "./compact-balance"

const AVATAR_SIZE = 40
const TEXT_GAP = 3
const TOUCH_TARGET = Platform.OS === "android" ? 48 : 44

const rowFrame: ViewStyle = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: 4,
  paddingHorizontal: 14,
  paddingVertical: 12,
}

const personFrame: ViewStyle = {
  alignItems: "flex-start",
  flex: 1,
  flexDirection: "row",
  gap: 12,
  minWidth: 0,
}

export function PersonRow({
  balances,
  converted,
  email,
  onPress,
  person,
  sharedRatesDate = null,
  showEmail = false,
}: {
  balances: readonly MoneyBody[]
  converted?: ConvertedBalancesBody | null
  email: string | null
  onPress: () => void
  person: Person
  sharedRatesDate?: string | null
  showEmail?: boolean
}) {
  const { colors } = useTheme()
  const stacked = useStackedRows()
  const [emailOpen, setEmailOpen] = useState(false)
  const balance = compactBalanceFor(balances, converted)
  const name = person.name.trim() || "Someone"
  const address = email?.trim() ?? ""
  const emailVisible = address !== "" && (showEmail || emailOpen)
  const emailButton =
    address === "" || showEmail ? null : (
      <Pressable
        accessibilityLabel={
          emailOpen ? `Hide email for ${name}` : `Show email for ${name}`
        }
        accessibilityRole="button"
        accessibilityState={{ expanded: emailOpen }}
        onPress={() => setEmailOpen((open) => !open)}
        style={({ pressed }) => ({
          alignItems: "center",
          justifyContent: "center",
          minHeight: TOUCH_TARGET,
          minWidth: TOUCH_TARGET,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Ionicons
          color={colors.muted}
          name={emailOpen ? "mail-open-outline" : "mail-outline"}
          size={20}
        />
      </Pressable>
    )

  return (
    <View style={rowFrame}>
      <Pressable
        accessibilityHint="Opens this person"
        collapsable={false}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => ({
          ...personFrame,
          opacity: pressed ? 0.65 : 1,
        })}
        testID="friend-row"
      >
        <Avatar
          id={person.id}
          isPlaceholder={person.is_placeholder}
          name={person.name}
          size={AVATAR_SIZE}
        />
        <View style={{ flex: 1, gap: TEXT_GAP, minWidth: 0 }}>
          <CompactBalance
            balance={balance}
            sharedRatesDate={sharedRatesDate}
            stacked={stacked}
            title={name}
            titleAccessibilityLabel={personAccessibleName(person)}
          />
          {emailVisible ? (
            <AppText
              accessibilityLabel={`Email ${address}`}
              tone="muted"
              variant="caption"
            >
              {address}
            </AppText>
          ) : null}
        </View>
      </Pressable>
      {emailButton}
    </View>
  )
}

export function PersonRowSkeleton() {
  return (
    <View style={rowFrame}>
      <View style={personFrame}>
        <SkeletonCircle size={AVATAR_SIZE} />
        <View style={{ flex: 1 }}>
          <CompactBalanceSkeleton title />
        </View>
      </View>
    </View>
  )
}
