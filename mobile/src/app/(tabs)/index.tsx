import {
  FINISH_SETUP_BODY,
  FINISH_SETUP_BUTTON,
  FINISH_SETUP_DISMISS_LABEL,
  FINISH_SETUP_TITLE,
} from "@chipin/core/first-run"
import {
  HOME_CONVERSION_PREFIX,
  HOME_CONVERSION_SEPARATOR,
  HOME_CONVERSION_SUFFIX,
  HOME_SOURCES_SEPARATOR,
  type HomeAmountGroup,
  type HomeFigures,
  type HomePerson,
  type HomeStanding,
  homeConversionLine,
  homeConversionPartSuffix,
  homeConversionParts,
  homeFigures,
  homeNetGroups,
  homePeople,
  homePersonBalanceParts,
  homePersonSourcesLine,
  homePersonSourcesMixed,
  homeStanding,
  homeSummaryGroups,
  SOURCE_DIRECTION_OWE,
  SOURCE_DIRECTION_OWED,
} from "@chipin/core/home"
import { personAccessibleName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { FxBreakdownSheet } from "@/components/conversion/fx-breakdown-sheet"
import { Divider } from "@/components/divider"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { Money } from "@/components/money"
import { contentColumn, Screen } from "@/components/screen"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextLink } from "@/components/text-link"
import {
  useGetV1Balances,
  useGetV1Groups,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { shouldShowFinishSetupCard } from "@/lib/onboarding"
import { pluralize } from "@/lib/plural"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { clearSetupSkippedFor } from "@/session/store"
import { useSession } from "@/session/use-session"
import { useStackedRows } from "@/theme/layout"
import { radii, type ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SKELETON_ROWS = [0, 1, 2, 3] as const
const AVATAR_SIZE = 40
const AVATAR_GAP = 12
const SETTLE_LABEL_WIDTH = 58
const TEXT_GAP = 3

const personRowFrame: ViewStyle = { gap: 10, paddingVertical: 10 }

const personLineFrame: ViewStyle = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: 10,
}

const personContentFrame: ViewStyle = {
  alignItems: "flex-start",
  flex: 1,
  flexDirection: "row",
  gap: AVATAR_GAP,
}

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

const summaryLabels: Record<HomeAmountGroup["direction"], string> = {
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
        Overall, {converted.netMinor > 0 ? "you are owed" : "you owe"}{" "}
        <Money
          amountMinor={Math.abs(converted.netMinor)}
          currency={converted.currency}
          tone={converted.netMinor > 0 ? "owed" : "owe"}
          variant="title"
        />
      </AppText>
    )
  }

  const groups = homeNetGroups(figures)
  return (
    <AppText variant="title">
      Overall,{" "}
      {groups.map((group, groupIndex) => (
        <AppText key={group.direction} variant="title">
          {groupIndex > 0 ? "; " : ""}
          {group.direction === "owed" ? "you are owed " : "you owe "}
          {group.amounts.map((amount, index) => (
            <AppText key={amount.currency} variant="title">
              {index > 0 ? HOME_CONVERSION_SEPARATOR : ""}
              <Money
                amountMinor={amount.amountMinor}
                currency={amount.currency}
                tone={group.direction}
                variant="title"
              />
            </AppText>
          ))}
        </AppText>
      ))}
    </AppText>
  )
}

function Summary({ groups }: { groups: HomeAmountGroup[] }) {
  if (groups.length === 0) {
    return null
  }

  return (
    <AppText tone="muted" variant="small">
      {groups.map((group, groupIndex) => (
        <AppText key={group.direction} tone="muted" variant="small">
          {groupIndex > 0 ? HOME_SOURCES_SEPARATOR : ""}
          {groupIndex === 0
            ? capitalise(summaryLabels[group.direction])
            : summaryLabels[group.direction]}{" "}
          {group.amounts.map((amount, index) => (
            <AppText key={amount.currency} tone="muted" variant="small">
              {index > 0 ? HOME_CONVERSION_SEPARATOR : ""}
              <Money
                amountMinor={amount.amountMinor}
                currency={amount.currency}
                tone={group.direction}
              />
            </AppText>
          ))}
        </AppText>
      ))}
    </AppText>
  )
}

function ConversionLine({
  figures,
  onOpen,
}: {
  figures: HomeFigures
  onOpen: () => void
}) {
  const { colors } = useTheme()
  const parts = homeConversionParts(figures)
  const converted = figures.converted
  const line = homeConversionLine(figures)
  if (parts.length === 0 || converted === null || line === null) {
    return null
  }
  return (
    <View
      style={{
        backgroundColor: colors.accentSoft,
        borderRadius: radii.card,
      }}
    >
      <Pressable
        accessibilityLabel={line}
        accessibilityRole="button"
        onPress={onOpen}
        style={({ pressed }) => ({
          alignItems: "center",
          flexDirection: "row",
          gap: 6,
          minHeight: 44,
          opacity: pressed ? 0.65 : 1,
          paddingHorizontal: 12,
        })}
      >
        <Ionicons
          color={colors.muted}
          name="information-circle-outline"
          size={18}
        />
        <AppText tone="muted" variant="small">
          {HOME_CONVERSION_PREFIX}
          {parts.map((part, index) => (
            <AppText
              key={`${part.currency}-${part.direction}`}
              tone="muted"
              variant="small"
            >
              {index > 0 ? HOME_CONVERSION_SEPARATOR : ""}
              <Money
                amountMinor={part.amountMinor}
                currency={part.currency}
                tone={part.direction === "owed" ? "owed" : "owe"}
              />
              {homeConversionPartSuffix(part, parts)}
            </AppText>
          ))}
          {HOME_CONVERSION_SUFFIX}
        </AppText>
      </Pressable>
    </View>
  )
}

function FinishSetupCard({
  onFinish,
  onDismiss,
}: {
  onFinish: () => void
  onDismiss: () => void
}) {
  const { colors } = useTheme()
  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.card,
        borderWidth: 1,
        gap: 12,
        padding: 16,
      }}
    >
      <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1, gap: 8 }}>
          <AppText variant="heading">{FINISH_SETUP_TITLE}</AppText>
          <AppText tone="muted" variant="small">
            {FINISH_SETUP_BODY}
          </AppText>
        </View>
        <Pressable
          accessibilityLabel={FINISH_SETUP_DISMISS_LABEL}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onDismiss}
          style={({ pressed }) => ({
            alignItems: "center",
            justifyContent: "center",
            minHeight: 44,
            minWidth: 44,
            opacity: pressed ? 0.65 : 1,
          })}
        >
          <Ionicons color={colors.muted} name="close" size={22} />
        </Pressable>
      </View>
      <Button label={FINISH_SETUP_BUTTON} onPress={onFinish} />
    </View>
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
  const sourcesMixed = homePersonSourcesMixed(entry)
  const balanceParts = homePersonBalanceParts(entry)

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
      <View style={personLineFrame}>
        <Pressable
          accessibilityHint="Opens this person"
          accessibilityRole="button"
          onPress={onOpen}
          style={({ pressed }) => ({
            ...personContentFrame,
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
            <AppText
              accessibilityLabel={personAccessibleName(entry.person)}
              numberOfLines={stacked ? 2 : 1}
              variant="heading"
            >
              {name}
            </AppText>
            <AppText variant="small">
              {balanceParts.map((part, index) =>
                part.kind === "text" ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: sentence parts are in a fixed order
                  <AppText key={index} tone="muted" variant="small">
                    {part.text}
                  </AppText>
                ) : (
                  <Money
                    // biome-ignore lint/suspicious/noArrayIndexKey: sentence parts are in a fixed order
                    key={index}
                    amountMinor={part.amountMinor}
                    currency={part.currency}
                    tone={part.direction}
                  />
                )
              )}
            </AppText>
            <ConvertedAmount converted={entry.converted} />
            {entry.sources.length > 0 ? (
              <AppText
                accessibilityLabel={homePersonSourcesLine(entry)}
                tone="muted"
                variant="caption"
              >
                {entry.sources.map((source, index) => (
                  <AppText
                    key={`${source.groupId ?? "direct"}-${source.currency}`}
                    tone="muted"
                    variant="caption"
                  >
                    {index > 0 ? HOME_SOURCES_SEPARATOR : ""}
                    {source.label}
                    {sourcesMixed
                      ? `, ${
                          source.amountMinor > 0
                            ? SOURCE_DIRECTION_OWED
                            : SOURCE_DIRECTION_OWE
                        } `
                      : " "}
                    <Money
                      amountMinor={Math.abs(source.amountMinor)}
                      currency={source.currency}
                      tone={source.amountMinor > 0 ? "owed" : "owe"}
                      variant="caption"
                    />
                  </AppText>
                ))}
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
      <View style={personLineFrame}>
        <View style={personContentFrame}>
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
  const { colors } = useTheme()
  const session = useSession()
  const router = useRouter()
  const [settledOpen, setSettledOpen] = useState(false)
  const [fxOpen, setFxOpen] = useState(false)

  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const balancesQuery = useGetV1Balances({ query: { subscribed } })
  const groupsQuery = useGetV1Groups(
    { include_archived: false },
    { query: { subscribed } }
  )

  const me = successData(meQuery.data?.data)
  const balances = successData(balancesQuery.data?.data)
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const friends = balances?.friends ?? []
  const meId = me?.id ?? ""

  const figures = homeFigures(balances)
  const people = homePeople(friends)
  const standing = homeStanding(figures, people)
  const summary = homeSummaryGroups(figures)
  const loading =
    balancesQuery.isLoading || groupsQuery.isLoading || meQuery.isLoading
  const isEmpty = groups.length === 0 && friends.length === 0

  const showFinishSetup = shouldShowFinishSetupCard({
    me,
    origin: session.origin,
    records: session.setupRecords,
  })

  const refresh = usePullToRefresh([
    balancesQuery.refetch,
    groupsQuery.refetch,
    meQuery.refetch,
  ])

  return (
    <Screen
      footer={
        <View
          pointerEvents="box-none"
          style={{
            alignItems: "center",
            bottom: 16,
            left: 0,
            position: "absolute",
            right: 0,
          }}
        >
          <View
            pointerEvents="box-none"
            style={[
              contentColumn,
              { alignItems: "flex-end", paddingHorizontal: 20 },
            ]}
          >
            <Pressable
              accessibilityLabel="Add expense"
              accessibilityRole="button"
              onPress={() => router.push("/expense/new")}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: colors.accent,
                borderRadius: radii.pill,
                elevation: 6,
                flexDirection: "row",
                gap: 6,
                minHeight: 48,
                opacity: pressed ? 0.85 : 1,
                paddingHorizontal: 18,
              })}
              testID="add-expense-pill"
            >
              <Ionicons color={colors.onAccent} name="add" size={20} />
              <AppText tone="onAccent" variant="heading">
                Add expense
              </AppText>
            </Pressable>
          </View>
        </View>
      }
      refresh={refresh}
    >
      <ScreenHeader
        right={
          <HeaderAction
            accessibilityLabel="Search expenses"
            name="search-outline"
            onPress={() => router.push("/expenses")}
          />
        }
        title="Home"
      />

      {!loading && showFinishSetup ? (
        <FinishSetupCard
          onDismiss={() => clearSetupSkippedFor(meId)}
          onFinish={() => router.push("/onboarding/about?standalone=1")}
        />
      ) : null}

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
          <Button
            label="New group"
            onPress={() => router.push("/group/new")}
            variant="secondary"
          />
          <Pressable
            accessibilityRole="link"
            hitSlop={8}
            onPress={() => router.push("/settings/import-export")}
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
          <Summary groups={summary} />
          <ConversionLine figures={figures} onOpen={() => setFxOpen(true)} />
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

      <View style={{ height: 96 }} />
      {figures.converted ? (
        <FxBreakdownSheet
          figures={figures}
          onClose={() => setFxOpen(false)}
          visible={fxOpen}
        />
      ) : null}
    </Screen>
  )
}
