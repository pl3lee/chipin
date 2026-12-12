import {
  type HomeFigures,
  type HomePerson,
  type HomeStanding,
  type HomeSummaryEntry,
  homeFigures,
  homePeople,
  homeStanding,
  homeSummary,
} from "@chipin/core/home"
import { useRouter } from "expo-router"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Alert, Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { Divider } from "@/components/divider"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { Money } from "@/components/money"
import { Screen } from "@/components/screen"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextLink } from "@/components/text-link"
import {
  useGetV1Balances,
  useGetV1Groups,
  useGetV1Me,
  useGetV1SettleUp,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { ratesSentence } from "@/lib/conversion"
import { describeError } from "@/lib/errors"
import { pluralize } from "@/lib/plural"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useLargeText, useStackedRows } from "@/theme/layout"
import { radii, type ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SKELETON_ROWS = [0, 1, 2, 3] as const
const AVATAR_SIZE = 40
const AVATAR_GAP = 12
const SETTLE_LABEL_WIDTH = 58
const TEXT_GAP = 3

const personRowFrame: ViewStyle = { gap: 10, paddingVertical: 10 }

const personLineFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "center",
  flexDirection: "row",
  gap: 10,
})

const personContentFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "flex-start" : "center",
  flex: 1,
  flexDirection: "row",
  gap: AVATAR_GAP,
})

const settleFrame = (colors: ThemeColors): ViewStyle => ({
  alignSelf: "flex-start",
  borderColor: colors.border,
  borderRadius: radii.pill,
  borderWidth: 1,
  justifyContent: "center",
  minHeight: 44,
  paddingHorizontal: 12,
})

const settleIndent: ViewStyle = { paddingLeft: AVATAR_SIZE + AVATAR_GAP }

const summaryLabels: Record<HomeSummaryEntry["direction"], string> = {
  owe: "you owe",
  owed: "you're owed",
}

const capitalise = (value: string) =>
  `${value.charAt(0).toUpperCase()}${value.slice(1)}`

function Headline({
  figures,
  standing,
}: {
  figures: HomeFigures
  standing: HomeStanding
}) {
  if (standing === "settled") {
    return <AppText variant="title">You&apos;re all settled up</AppText>
  }

  if (standing === "even") {
    return <AppText variant="title">Overall, you&apos;re even</AppText>
  }

  const converted = figures.converted
  if (converted) {
    return (
      <AppText variant="title">
        Overall, {converted.netMinor > 0 ? "you're owed" : "you owe"}{" "}
        <Money
          amountMinor={Math.abs(converted.netMinor)}
          currency={converted.currency}
          tone={converted.netMinor > 0 ? "owed" : "owe"}
          variant="title"
        />
        {figures.mixedCurrencies ? (
          <>
            {" "}
            <RatesNote
              currency={converted.currency}
              ratesDate={converted.ratesDate}
            />
          </>
        ) : null}
      </AppText>
    )
  }

  const nets = figures.rows.filter((row) => row.netMinor !== 0)
  return (
    <AppText variant="title">
      Overall,{" "}
      {nets.map((row, index) => (
        <AppText key={row.currency} variant="title">
          {index > 0 ? " and " : ""}
          {row.netMinor > 0 ? "you're owed" : "you owe"}{" "}
          <Money
            amountMinor={Math.abs(row.netMinor)}
            currency={row.currency}
            tone={row.netMinor > 0 ? "owed" : "owe"}
            variant="title"
          />
        </AppText>
      ))}
    </AppText>
  )
}

function Summary({ entries }: { entries: HomeSummaryEntry[] }) {
  if (entries.length === 0) {
    return null
  }

  return (
    <AppText tone="muted" variant="small">
      {entries.map((entry, index) => (
        <AppText
          key={`${entry.currency}-${entry.direction}`}
          tone="muted"
          variant="small"
        >
          {index > 0 ? " · " : ""}
          {index === 0
            ? capitalise(summaryLabels[entry.direction])
            : summaryLabels[entry.direction]}{" "}
          <Money
            amountMinor={entry.amountMinor}
            currency={entry.currency}
            tone={entry.direction}
          />
        </AppText>
      ))}
    </AppText>
  )
}

// Sits next to the converted total so the approximation reads with it.
function RatesNote({
  currency,
  ratesDate,
}: {
  currency: string
  ratesDate: string
}) {
  const sentence = ratesSentence(ratesDate)

  return (
    <AppText
      accessibilityLabel={sentence}
      accessibilityRole="button"
      onPress={() => Alert.alert(`Converted to ${currency}`, sentence)}
      tone="muted"
      variant="title"
    >
      ≈
    </AppText>
  )
}

function PersonRow({
  entry,
  onOpen,
  onSettle,
}: {
  entry: HomePerson
  onOpen: () => void
  onSettle: () => void
}) {
  const { colors } = useTheme()
  // A long name, or big text, leaves no room beside it for the pill: the row
  // stacks the way the friends list does.
  const stacked = useStackedRows()
  const name = entry.person.name.trim() || "Someone"

  const settleUp = (
    <Pressable
      accessibilityLabel={`Settle up with ${name}`}
      accessibilityRole="button"
      onPress={onSettle}
      style={({ pressed }) => ({
        ...settleFrame(colors),
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <AppText tone="accent" variant="small">
        Settle up
      </AppText>
    </Pressable>
  )

  return (
    <View style={personRowFrame}>
      <View style={personLineFrame(stacked)}>
        <Pressable
          accessibilityHint="Opens this person"
          accessibilityRole="button"
          onPress={onOpen}
          style={({ pressed }) => ({
            ...personContentFrame(stacked),
            opacity: pressed ? 0.65 : 1,
          })}
          testID="balance-row"
        >
          <Avatar
            id={entry.person.id}
            isPlaceholder={entry.person.is_placeholder}
            name={entry.person.name}
            size={AVATAR_SIZE}
          />
          <View style={{ flex: 1, gap: TEXT_GAP }}>
            <AppText numberOfLines={stacked ? 2 : 1} variant="heading">
              {name}
            </AppText>
            {entry.balances.map((balance) => (
              <AppText key={balance.currency} variant="small">
                <AppText tone="muted" variant="small">
                  {balance.amountMinor > 0 ? "owes you " : "you owe "}
                </AppText>
                <Money
                  amountMinor={Math.abs(balance.amountMinor)}
                  currency={balance.currency}
                  tone={balance.amountMinor > 0 ? "owed" : "owe"}
                />
              </AppText>
            ))}
            <ConvertedAmount converted={entry.converted} />
            {entry.via.length > 0 ? (
              <AppText tone="muted" variant="caption">
                via {entry.via.join(", ")}
              </AppText>
            ) : null}
          </View>
        </Pressable>
        {stacked ? null : settleUp}
      </View>
      {stacked ? <View style={settleIndent}>{settleUp}</View> : null}
    </View>
  )
}

function PersonRowSkeleton() {
  const { colors } = useTheme()
  const stacked = useStackedRows()

  const settle = (
    <View style={settleFrame(colors)}>
      <SkeletonText variant="small" width={SETTLE_LABEL_WIDTH} />
    </View>
  )

  return (
    <View style={personRowFrame}>
      <View style={personLineFrame(stacked)}>
        <View style={personContentFrame(stacked)}>
          <SkeletonCircle size={AVATAR_SIZE} />
          <View style={{ flex: 1, gap: TEXT_GAP }}>
            <SkeletonText variant="heading" width="45%" />
            <SkeletonText variant="small" width="55%" />
            <SkeletonText variant="caption" width="50%" />
          </View>
        </View>
        {stacked ? null : settle}
      </View>
      {stacked ? <View style={settleIndent}>{settle}</View> : null}
    </View>
  )
}

function HomeSkeleton() {
  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 6 }}>
        <SkeletonText variant="title" width="80%" />
        <SkeletonText variant="small" width="45%" />
      </View>
      <View>
        {SKELETON_ROWS.map((line) => (
          <View key={`home-skeleton-${line}`}>
            {line > 0 ? <Divider /> : null}
            <PersonRowSkeleton />
          </View>
        ))}
      </View>
    </View>
  )
}

export default function HomeScreen() {
  const router = useRouter()
  const [settledOpen, setSettledOpen] = useState(false)
  // Two half-width buttons leave "Add expense" two words at the largest text
  // size, so they stack instead.
  const stackedActions = useLargeText()

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const balancesQuery = useGetV1Balances({ query: { subscribed } })
  const settleUpQuery = useGetV1SettleUp(undefined, {
    query: { subscribed },
  })
  const groupsQuery = useGetV1Groups(
    { include_archived: false },
    { query: { subscribed } }
  )

  const me = successData(meQuery.data?.data)
  const balances = successData(balancesQuery.data?.data)
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const suggestions = successData(settleUpQuery.data?.data)?.suggestions
  const friends = balances?.friends ?? []
  const meId = me?.id ?? ""

  const figures = homeFigures(balances)
  const people = homePeople(friends, suggestions, groups, meId)
  const standing = homeStanding(figures, people)
  const summary = homeSummary(figures)
  const loading =
    balancesQuery.isLoading || groupsQuery.isLoading || meQuery.isLoading
  const isEmpty = groups.length === 0 && friends.length === 0

  const refresh = usePullToRefresh([
    balancesQuery.refetch,
    settleUpQuery.refetch,
    groupsQuery.refetch,
    meQuery.refetch,
  ])

  return (
    <Screen refresh={refresh}>
      <ScreenHeader
        right={
          <View style={{ flexDirection: "row", gap: 4 }}>
            <HeaderAction
              accessibilityLabel="Search expenses"
              name="search-outline"
              onPress={() => router.push("/expenses")}
            />
            <HeaderAction
              accessibilityLabel="Add expense"
              name="add"
              onPress={() => router.push("/expense/new")}
            />
          </View>
        }
        title="Home"
      />

      {loading ? <HomeSkeleton /> : null}

      {balancesQuery.error ? (
        <ErrorNotice
          message={describeError(balancesQuery.error)}
          onRetry={refresh.retry}
        />
      ) : null}

      {!loading && !balancesQuery.error && isEmpty ? (
        <View style={{ gap: 14 }}>
          <AppText tone="muted">
            Add a group or an expense and ChipIn keeps track of who owes whom.
          </AppText>
          <View
            style={{
              flexDirection: stackedActions ? "column" : "row",
              gap: 10,
            }}
          >
            <Button
              label="New group"
              onPress={() => router.push("/group/new")}
              style={stackedActions ? undefined : { flex: 1 }}
              variant="secondary"
            />
            <Button
              label="Add expense"
              onPress={() => router.push("/expense/new")}
              style={stackedActions ? undefined : { flex: 1 }}
            />
          </View>
          <Pressable
            accessibilityRole="link"
            hitSlop={8}
            onPress={() => router.push("/(tabs)/settings")}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <AppText
              style={{ textDecorationLine: "underline" }}
              tone="muted"
              variant="small"
            >
              Import a Splitwise CSV
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {!loading && !isEmpty ? (
        <View style={{ gap: 6 }}>
          <Headline figures={figures} standing={standing} />
          <Summary entries={summary} />
        </View>
      ) : null}

      {!loading && !isEmpty && people.active.length > 0 ? (
        <View>
          {people.active.map((entry, index) => (
            <View key={entry.person.id}>
              {index > 0 ? <Divider /> : null}
              <PersonRow
                entry={entry}
                onOpen={() => router.push(`/friend/${entry.person.id}`)}
                onSettle={() =>
                  router.push({
                    pathname: "/settle-up",
                    params: { personId: entry.person.id },
                  })
                }
              />
            </View>
          ))}
        </View>
      ) : null}

      {!loading && !isEmpty && people.settled.length > 0 ? (
        <View style={{ gap: 8 }}>
          <TextLink
            expanded={settledOpen}
            onPress={() => setSettledOpen((open) => !open)}
          >
            {settledOpen
              ? "Hide settled friends"
              : `Show ${pluralize(people.settled.length, "settled friend")}`}
          </TextLink>
          {settledOpen
            ? people.settled.map((person) => (
                <Pressable
                  accessibilityHint="Opens this person"
                  accessibilityRole="button"
                  key={person.id}
                  onPress={() => router.push(`/friend/${person.id}`)}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 10,
                    opacity: pressed ? 0.6 : 1,
                    paddingVertical: 4,
                  })}
                >
                  <Avatar
                    id={person.id}
                    isPlaceholder={person.is_placeholder}
                    name={person.name}
                  />
                  <AppText
                    numberOfLines={1}
                    style={{ flex: 1 }}
                    tone="muted"
                    variant="heading"
                  >
                    {person.name}
                  </AppText>
                </Pressable>
              ))
            : null}
        </View>
      ) : null}
    </Screen>
  )
}
