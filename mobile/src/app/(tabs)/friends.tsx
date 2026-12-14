import { ADD_FRIEND_PARAM, addFriendRequested } from "@chipin/core/first-run"
import {
  friendBalanceDirection,
  outstandingBalances,
} from "@chipin/core/friend"
import type { FriendBalanceBody } from "@chipin/core/generated/model"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { ListCard } from "@/components/list-card"
import { FriendFormSheet } from "@/components/people/friend-form-sheet"
import { PersonRow, PersonRowSkeleton } from "@/components/people/person-row"
import { AppText } from "@/components/text"
import { Screen } from "@/components/screen"
import { useGetV1Balances, useGetV1Friends } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

const SKELETON_ROWS = [0, 1, 2] as const

export default function FriendsScreen() {
  const router = useRouter()
  const { addFriend } = useLocalSearchParams<{ addFriend?: string }>()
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
  const loading = friendsQuery.isLoading || balancesQuery.isLoading
  const friendGroups = [
    { direction: "owed" as const, title: "Owes you" },
    { direction: "owe" as const, title: "You owe" },
    { direction: "settled" as const, title: "Settled" },
  ].map(({ direction, title }) => ({
    friends: friends.filter(
      (friend) =>
        friendBalanceDirection(balancesByPerson.get(friend.id)?.balances) ===
        direction
    ),
    title,
  }))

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

      {loading ? (
        <ListCard>
          {SKELETON_ROWS.map((line) => (
            <PersonRowSkeleton key={`friend-skeleton-${line}`} />
          ))}
        </ListCard>
      ) : (
        <>
          {error ? (
            <ErrorNotice
              message={describeError(error)}
              onRetry={refresh.retry}
            />
          ) : null}

          {!error && friends.length === 0 ? (
            <EmptyState
              actionLabel="Add your first friend"
              body="Add the people you split rent, trips and dinners with. They do not need an account yet."
              onAction={() => setAddOpen(true)}
              title="No friends yet."
            />
          ) : null}

          {friends.length > 0 ? (
            friendGroups
              .filter((group) => group.friends.length > 0)
              .map((group) => (
                <View key={group.title} style={{ gap: 8 }}>
                  <AppText variant="heading">{group.title}</AppText>
                  <ListCard>
                    {group.friends.map((friend) => (
                      <PersonRow
                        balances={outstandingBalances(
                          balancesByPerson.get(friend.id)?.balances
                        )}
                        converted={
                          balancesByPerson.get(friend.id)?.converted
                        }
                        email={friend.email}
                        key={friend.id}
                        onPress={() => router.push(`/friend/${friend.id}`)}
                        person={friend}
                      />
                    ))}
                  </ListCard>
                </View>
              ))
          ) : null}
        </>
      )}

      <FriendFormSheet
        onClose={() => {
          setAddOpen(false)
          if (addFriendRequested(addFriend)) {
            router.setParams({ [ADD_FRIEND_PARAM]: undefined })
          }
        }}
        visible={addOpen || addFriendRequested(addFriend)}
      />
    </Screen>
  )
}
