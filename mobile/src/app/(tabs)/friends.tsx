import { useRouter } from "expo-router"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { View } from "react-native"

import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { FriendFormSheet } from "@/components/people/friend-form-sheet"
import { PersonRow, PersonRowSkeleton } from "@/components/people/person-row"
import { Screen } from "@/components/screen"
import { useGetV1Balances, useGetV1Friends } from "@/generated/api/client"
import type { FriendBalanceBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { outstandingMoney } from "@/lib/friend-balance"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { radii, type ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SKELETON_ROWS = [0, 1, 2] as const

const listCard = (colors: ThemeColors): ViewStyle => ({
  backgroundColor: colors.card,
  borderColor: colors.border,
  borderRadius: radii.card,
  borderWidth: 1,
  overflow: "hidden",
})

export default function FriendsScreen() {
  const router = useRouter()
  const { colors } = useTheme()
  const [addOpen, setAddOpen] = useState(false)
  const subscribed = useScreenSubscribed()
  const friendsQuery = useGetV1Friends({ query: { subscribed } })
  const balancesQuery = useGetV1Balances({ query: { subscribed } })

  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const balancesByPerson = new Map<string, FriendBalanceBody>(
    (successData(balancesQuery.data?.data)?.friends ?? []).map((line) => [
      line.person.id,
      line,
    ])
  )
  const error = friendsQuery.error

  const refresh = usePullToRefresh([
    friendsQuery.refetch,
    balancesQuery.refetch,
  ])

  return (
    <Screen refresh={refresh}>
      <ScreenHeader
        right={
          <HeaderAction
            accessibilityLabel="Add friend"
            name="person-add-outline"
            onPress={() => setAddOpen(true)}
          />
        }
        title="Friends"
      />

      {friendsQuery.isLoading ? (
        <View style={listCard(colors)}>
          {SKELETON_ROWS.map((line) => (
            <View key={`friend-skeleton-${line}`}>
              {line > 0 ? <Divider /> : null}
              <PersonRowSkeleton />
            </View>
          ))}
        </View>
      ) : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={refresh.retry} />
      ) : null}

      {!friendsQuery.isLoading && !error && friends.length === 0 ? (
        <EmptyState
          actionLabel="Add your first friend"
          body="Add the people you split rent, trips and dinners with. They do not need an account yet."
          onAction={() => setAddOpen(true)}
          title="No friends yet."
        />
      ) : null}

      {friends.length > 0 ? (
        <View style={listCard(colors)}>
          {friends.map((friend, index) => (
            <View key={friend.id}>
              {index > 0 ? <Divider /> : null}
              <PersonRow
                balances={outstandingMoney(
                  balancesByPerson.get(friend.id)?.balances
                )}
                converted={balancesByPerson.get(friend.id)?.converted}
                email={friend.email}
                onPress={() => router.push(`/friend/${friend.id}`)}
                person={friend}
              />
            </View>
          ))}
        </View>
      ) : null}

      <FriendFormSheet onClose={() => setAddOpen(false)} visible={addOpen} />
    </Screen>
  )
}
