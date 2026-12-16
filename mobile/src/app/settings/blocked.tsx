import { useRouter } from "expo-router"
import { View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { EmptyState } from "@/components/empty-state"
import { ScreenHeader } from "@/components/header"
import { ListCard } from "@/components/list-card"
import { Screen } from "@/components/screen"
import { SectionError } from "@/components/section-error"
import { SkeletonCircle, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useBlockPerson } from "@/components/use-block-person"
import { useGetV1Blocks } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function BlockedPeopleScreen() {
  const router = useRouter()
  const subscribed = useScreenSubscribed()
  const query = useGetV1Blocks({ query: { subscribed } })
  const { unblock } = useBlockPerson()
  const response = successData(query.data?.data)
  const people = response?.blocked ?? []

  return (
    <Screen>
      <ScreenHeader onBack={() => router.back()} title="Blocked people" />
      {query.isLoading ? (
        <ListCard>
          {[0, 1, 2].map((index) => (
            <View
              key={index}
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: 12,
                minHeight: 64,
                paddingHorizontal: 14,
              }}
            >
              <SkeletonCircle size={40} />
              <View style={{ flex: 1 }}>
                <SkeletonText variant="body" width="55%" />
              </View>
              <SkeletonText variant="small" width={58} />
            </View>
          ))}
        </ListCard>
      ) : response == null ? (
        <SectionError
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          section="blocked"
        />
      ) : people.length === 0 ? (
        <EmptyState
          body="You haven't blocked anyone. Block someone from their comment or their page."
          title="Nobody blocked"
        />
      ) : (
        <ListCard>
          {people.map((person) => (
            <View
              key={person.id}
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: 12,
                minHeight: 64,
                paddingHorizontal: 14,
              }}
            >
              <Avatar
                id={person.id}
                isPlaceholder={person.is_placeholder}
                name={person.name}
                size={40}
              />
              <AppText style={{ flex: 1 }} variant="body">
                {person.name}
              </AppText>
              <Button
                label="Unblock"
                onPress={() => void unblock(person.id, person.name)}
                variant="secondary"
              />
            </View>
          ))}
        </ListCard>
      )}
    </Screen>
  )
}
