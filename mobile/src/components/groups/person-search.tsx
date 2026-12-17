import type { Person } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Pressable, TextInput, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { AppText } from "@/components/text"
import { useGetV1People } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { useDebouncedValue } from "./use-debounced-value"

const MAX_RESULTS = 5

export const PERSON_SEARCH_HEIGHT = 50

export function PersonSearch({
  disabled = false,
  excludeIds,
  inputLabel,
  onCreate,
  onSelect,
  placeholder = "Search or add people",
}: {
  disabled?: boolean
  excludeIds?: readonly string[]
  inputLabel: string
  onCreate: (name: string) => void
  onSelect: (person: Person) => void
  placeholder?: string
}) {
  const { colors } = useTheme()
  const [query, setQuery] = useState("")
  const typed = query.trim()
  const debounced = useDebouncedValue(typed, 200)
  const subscribed = useScreenSubscribed()
  const peopleQuery = useGetV1People(
    { q: debounced },
    { query: { enabled: debounced.length > 0, subscribed } }
  )
  const excluded = new Set(excludeIds ?? [])
  const people = (successData(peopleQuery.data?.data)?.people ?? [])
    .filter((person) => !excluded.has(person.id))
    .slice(0, MAX_RESULTS)

  const reset = () => setQuery("")

  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          alignItems: "center",
          backgroundColor: colors.card,
          borderColor: colors.fieldBorder,
          borderRadius: radii.control,
          borderWidth: 1,
          flexDirection: "row",
          gap: 8,
          minHeight: PERSON_SEARCH_HEIGHT,
          paddingHorizontal: 12,
        }}
      >
        <Ionicons color={colors.muted} name="search" size={18} />
        <TextInput
          accessibilityLabel={inputLabel}
          autoCapitalize="words"
          autoCorrect={false}
          editable={!disabled}
          onChangeText={setQuery}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          returnKeyType="search"
          selectionColor={colors.accent}
          style={{
            color: colors.ink,
            flex: 1,
            fontFamily: "Geist_400Regular",
            fontSize: 16,
            minHeight: 48,
            paddingVertical: 10,
          }}
          value={query}
        />
        {query.length > 0 ? (
          <Pressable
            accessibilityLabel="Clear people search"
            accessibilityRole="button"
            hitSlop={8}
            onPress={reset}
            style={({ pressed }) => ({
              alignItems: "center",
              height: 44,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
              width: 44,
            })}
          >
            <Ionicons color={colors.muted} name="close-circle" size={18} />
          </Pressable>
        ) : null}
      </View>

      {typed.length > 0 ? (
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.fieldBorder,
            borderRadius: radii.card,
            borderWidth: 1,
            overflow: "hidden",
          }}
        >
          {people.map((person, index) => (
            <View key={person.id}>
              {index > 0 ? (
                <View style={{ backgroundColor: colors.border, height: 1 }} />
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  onSelect(person)
                  reset()
                }}
                style={({ pressed }) => ({
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 10,
                  minHeight: 52,
                  opacity: pressed ? 0.6 : 1,
                  paddingHorizontal: 12,
                })}
              >
                <Avatar
                  id={person.id}
                  isPlaceholder={person.is_placeholder}
                  name={person.name}
                  size={30}
                />
                <View style={{ flex: 1 }}>
                  <AppText numberOfLines={1} variant="heading">
                    {person.name}
                  </AppText>
                  <AppText numberOfLines={1} tone="muted" variant="caption">
                    {person.email ?? "Placeholder"}
                  </AppText>
                </View>
              </Pressable>
            </View>
          ))}

          <View style={{ backgroundColor: colors.border, height: 1 }} />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onCreate(typed)
              reset()
            }}
            style={({ pressed }) => ({
              alignItems: "center",
              flexDirection: "row",
              gap: 10,
              minHeight: 52,
              opacity: pressed ? 0.6 : 1,
              paddingHorizontal: 12,
            })}
          >
            <View
              style={{
                alignItems: "center",
                borderColor: colors.fieldBorder,
                borderRadius: 15,
                borderStyle: "dashed",
                borderWidth: 1,
                height: 30,
                justifyContent: "center",
                width: 30,
              }}
            >
              <Ionicons color={colors.muted} name="add" size={16} />
            </View>
            <View style={{ flex: 1 }}>
              <AppText numberOfLines={1} variant="body">
                Add{" "}
                <AppText
                  style={{ fontFamily: "Geist_500Medium" }}
                  variant="body"
                >
                  {typed}
                </AppText>
              </AppText>
              <AppText tone="muted" variant="caption">
                new placeholder
              </AppText>
            </View>
          </Pressable>

          {peopleQuery.isFetching && people.length === 0 ? (
            <AppText
              style={{ paddingHorizontal: 12, paddingVertical: 10 }}
              tone="muted"
              variant="caption"
            >
              Searching…
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
