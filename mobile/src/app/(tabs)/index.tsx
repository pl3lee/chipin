import {
  type CompactBalance as CompactBalanceValue,
  commonRatesDate,
  compactBalance,
  compactSectionTitle,
  homeBalanceSections,
} from "@chipin/core/compact-balance"
import {
  FINISH_SETUP_BODY,
  FINISH_SETUP_BUTTON,
  FINISH_SETUP_DISMISS_LABEL,
  FINISH_SETUP_TITLE,
} from "@chipin/core/first-run"
import {
  HOME_CONVERSION_SEPARATOR,
  HOME_SUMMARY_LABELS,
  type HomeFigures,
  type HomePerson,
  type HomeStanding,
  homeFigures,
  homeNetEstimateSentence,
  homeNetGroups,
  homePeople,
  homeStanding,
  homeSummary,
} from "@chipin/core/home"
import { personAccessibleName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Platform, Pressable, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { FxBreakdownSheet } from "@/components/conversion/fx-breakdown-sheet"
import { Divider } from "@/components/divider"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { Money } from "@/components/money"
import {
  CompactBalance,
  CompactBalanceSkeleton,
  CompactRatesNote,
} from "@/components/people/compact-balance"
import { contentColumn, Screen } from "@/components/screen"
import { SectionLabel } from "@/components/section-label"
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
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SKELETON_ROWS = [0, 1, 2, 3] as const
const AVATAR_SIZE = 40
const AVATAR_GAP = 12
const TEXT_GAP = 3

const personRowFrame: ViewStyle = { paddingVertical: 10 }

const personContentFrame: ViewStyle = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: AVATAR_GAP,
  minWidth: 0,
}

function Headline({
  estimate,
  figures,
  standing,
}: {
  estimate: string | null
  figures: HomeFigures
  standing: HomeStanding
}) {
  if (standing === "settled") {
    return (
      <AppText accessibilityLabel={estimate ?? undefined} variant="title">
        You&apos;re all settled up
      </AppText>
    )
  }

  const converted = figures.converted
  if (converted && estimate) {
    if (standing === "even") {
      return (
        <AppText accessibilityLabel={estimate} variant="title">
          {`Overall, you're even\n`}
          <AppText tone="muted" variant="title">
            {"≈ "}
            <Money
              amountMinor={0}
              currency={converted.currency}
              tone="muted"
              variant="title"
            />
          </AppText>
        </AppText>
      )
    }
    const owed = converted.netMinor > 0
    const tone = owed ? "owed" : "owe"
    return (
      <AppText accessibilityLabel={estimate} variant="title">
        {`Overall, ${owed ? "you are owed" : "you owe"}\n`}
        <AppText tone={tone} variant="title">
          {"≈ "}
          <Money
            amountMinor={Math.abs(converted.netMinor)}
            currency={converted.currency}
            tone={tone}
            variant="title"
          />
        </AppText>
      </AppText>
    )
  }

  if (standing === "even") {
    return <AppText variant="title">Overall, you&apos;re even</AppText>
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

function Summary({ figures }: { figures: HomeFigures }) {
  const entries = homeSummary(figures)
  const hasOwe = entries.some((entry) => entry.direction === "owe")
  const hasOwed = entries.some((entry) => entry.direction === "owed")
  if (!hasOwe || !hasOwed) {
    return null
  }

  return (
    <AppText style={{ flexWrap: "wrap" }} tone="muted" variant="small">
      {entries.map((entry, index) => {
        const label = HOME_SUMMARY_LABELS[entry.direction]
        return (
          <AppText
            key={`${entry.currency}-${entry.direction}`}
            tone="muted"
            variant="small"
          >
            {index > 0 ? " · " : ""}
            {index === 0
              ? label.charAt(0).toUpperCase() + label.slice(1)
              : label}{" "}
            <Money
              amountMinor={entry.amountMinor}
              currency={entry.currency}
              tone={entry.direction}
              variant="small"
            />
          </AppText>
        )
      })}
    </AppText>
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
  balance,
  entry,
  onOpen,
  sharedRatesDate,
}: {
  balance: CompactBalanceValue
  entry: HomePerson
  onOpen: () => void
  sharedRatesDate: string | null
}) {
  const stacked = useStackedRows()
  const name = entry.person.name.trim() || "Someone"

  return (
    <View style={personRowFrame}>
      <Pressable
        accessibilityHint="Opens this person"
        collapsable={false}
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
        <View style={{ flex: 1, gap: TEXT_GAP, minWidth: 0 }}>
          <CompactBalance
            balance={balance}
            sharedRatesDate={sharedRatesDate}
            stacked={stacked}
            title={name}
            titleAccessibilityLabel={personAccessibleName(entry.person)}
          />
        </View>
      </Pressable>
    </View>
  )
}

function PersonRowSkeleton() {
  return (
    <View style={personRowFrame}>
      <View style={personContentFrame}>
        <SkeletonCircle size={AVATAR_SIZE} />
        <View style={{ flex: 1 }}>
          <CompactBalanceSkeleton title />
        </View>
      </View>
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
  const insets = useSafeAreaInsets()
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
  const estimate = homeNetEstimateSentence(figures)
  const headlineEstimate =
    estimate !== null && figures.converted !== null
      ? {
          amountMinor: figures.converted.netMinor,
          currency: figures.converted.currency,
          ratesDate: figures.converted.ratesDate,
        }
      : null
  const activeBalances = new Map(
    people.active.map((entry) => [
      entry.person.id,
      compactBalance(entry.balances, entry.converted),
    ])
  )
  const rowEstimates = [...activeBalances.values()].map(
    (balance) => balance.estimate
  )
  const rowSharedRatesDate = commonRatesDate(rowEstimates)
  const headlineRatesDate = headlineEstimate?.ratesDate.trim() || null
  const sharedHeadlineRatesDate =
    headlineRatesDate !== null &&
    rowSharedRatesDate !== null &&
    headlineRatesDate === rowSharedRatesDate
  const headlineRateNoteEstimates =
    headlineEstimate === null
      ? []
      : sharedHeadlineRatesDate
        ? [...rowEstimates, headlineEstimate]
        : [headlineEstimate]
  const showRowRatesNote =
    rowSharedRatesDate !== null && !sharedHeadlineRatesDate
  const sections = homeBalanceSections(people.active)
  const balanceFor = (entry: HomePerson) =>
    activeBalances.get(entry.person.id) ??
    compactBalance(entry.balances, entry.converted)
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

  const addExpense = (
    <View
      pointerEvents="box-none"
      style={[
        contentColumn,
        {
          alignItems: "flex-end",
          paddingBottom: 12 + (Platform.OS === "ios" ? insets.bottom : 0),
          paddingHorizontal: 20,
          paddingTop: 12,
        },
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
          shadowColor: "#000",
          shadowOpacity: 0.18,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 3 },
          flexDirection: "row",
          gap: 6,
          minHeight: 48,
          maxWidth: "100%",
          opacity: pressed ? 0.85 : 1,
          paddingHorizontal: 18,
        })}
        testID="add-expense-pill"
      >
        <Ionicons color={colors.onAccent} name="add" size={20} />
        <AppText style={{ flexShrink: 1 }} tone="onAccent" variant="heading">
          Add expense
        </AppText>
      </Pressable>
    </View>
  )

  return (
    <Screen footer={addExpense} refresh={refresh}>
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
          <Button label="New group" onPress={() => router.push("/group/new")} />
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
        <View style={{ gap: 8 }}>
          <Headline estimate={estimate} figures={figures} standing={standing} />
          <Summary figures={figures} />
          <CompactRatesNote
            estimates={headlineRateNoteEstimates}
            onPress={
              figures.converted && estimate ? () => setFxOpen(true) : undefined
            }
          />
          {showRowRatesNote ? (
            <CompactRatesNote estimates={rowEstimates} />
          ) : null}
        </View>
      ) : null}

      {!loading && !isEmpty && sections.length > 0 ? (
        <View style={{ gap: 18 }}>
          {sections.map((section) => (
            <View key={section.direction}>
              <SectionLabel>
                {compactSectionTitle(section.direction)}
              </SectionLabel>
              <View>
                {section.people.map((entry, index) => (
                  <View key={entry.person.id}>
                    {index > 0 ? <Divider /> : null}
                    <PersonRow
                      balance={balanceFor(entry)}
                      entry={entry}
                      onOpen={() => router.push(`/friend/${entry.person.id}`)}
                      sharedRatesDate={rowSharedRatesDate}
                    />
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {!loading && !isEmpty && people.settled.length > 0 ? (
        <View style={{ gap: 8 }}>
          <TextLink
            expanded={settledOpen}
            disclosure
            onPress={() => setSettledOpen((open) => !open)}
            tone="accent"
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
                    accessibilityLabel={personAccessibleName(person)}
                    style={{ flex: 1 }}
                    tone="muted"
                    variant="heading"
                  >
                    {person.name.trim() || "Someone"}
                  </AppText>
                </Pressable>
              ))
            : null}
        </View>
      ) : null}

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
