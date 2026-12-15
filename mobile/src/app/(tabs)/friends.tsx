import { ADD_FRIEND_PARAM, addFriendRequested } from "@chipin/core/first-run"
import { friendSections, outstandingBalances } from "@chipin/core/friend"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { ListCard } from "@/components/list-card"
import { FriendFormSheet } from "@/components/people/friend-form-sheet"
import { PersonRow, PersonRowSkeleton } from "@/components/people/person-row"
import { Screen } from "@/components/screen"
import { SectionLabel } from "@/components/section-label"
import { useGetV1Balances, useGetV1Friends } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

const SKELETON_ROWS = [0, 1, 2] as const

export default function FriendsScreen() {
  const { colors } = useTheme()
  const router = useRouter()
  const { addFriend } = useLocalSearchParams<{ addFriend?: string }>()
  const [addOpen, setAddOpen] = useState(false)
  const subscribed = useScreenSubscribed()
  const friendsQuery = useGetV1Friends({ query: { subscribed } })
  const balancesQuery = useGetV1Balances({ query: { subscribed } })

  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const balanceLines = successData(balancesQuery.data?.data)?.friends ?? []
  const error = friendsQuery.error ?? balancesQuery.error
  const loading = friendsQuery.isLoading || balancesQuery.isLoading
  const sections = friendSections(friends, balanceLines)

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
              title="No friends yet"
            />
          ) : null}

          {!error && friends.length > 0 ? (
            <View style={{ gap: 18 }}>
              {sections.map((group) => (
                <View key={group.title} style={{ gap: 8 }}>
                  <SectionLabel>{group.title}</SectionLabel>
                  <ListCard>
                    {group.rows.map(({ balanceLine, friend }, rowIndex) => (
                      <View key={friend.id}>
                        {rowIndex > 0 ? (
                          <View
                            style={{
                              backgroundColor: colors.border,
                              height: StyleSheet.hairlineWidth,
                            }}
                          />
                        ) : null}
                        <PersonRow
                          balances={outstandingBalances(balanceLine?.balances)}
                          converted={balanceLine?.converted}
                          email={friend.email}
                          onPress={() => router.push(`/friend/${friend.id}`)}
                          person={friend}
                        />
                      </View>
                    ))}
                  </ListCard>
                </View>
              ))}
            </View>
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
