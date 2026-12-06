import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { FriendFormSheet } from "@/components/people/friend-form-sheet"
import { HeaderAction } from "@/components/people/header-action"
import { PersonRow } from "@/components/people/person-row"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { useGetV1Balances, useGetV1Friends } from "@/generated/api/client"
import type { FriendBalanceBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { outstandingMoney } from "@/lib/friend-balance"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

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

  const { onRefresh, refreshing } = usePullToRefresh([
    friendsQuery.refetch,
    balancesQuery.refetch,
  ])

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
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

      {friendsQuery.isLoading ? <SkeletonList rows={3} /> : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={onRefresh} />
      ) : null}

      {!friendsQuery.isLoading && !error && friends.length === 0 ? (
        <EmptyState
          actionLabel="Add your first friend"
          body="Add the people you split rent, trips and dinners with. They do not need an account yet."
          onAction={() => setAddOpen(true)}
          title="No friends yet"
        />
      ) : null}

      {friends.length > 0 ? (
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: 12,
            borderWidth: 1,
            overflow: "hidden",
          }}
        >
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
