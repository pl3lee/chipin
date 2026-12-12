import { liveMembers, pickerGroups } from "@chipin/core/expense-editor"
import type { EditorPerson } from "@chipin/core/person"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useMemo, useState } from "react"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Chip } from "@/components/chip"
import { AppText } from "@/components/text"
import { pluralize } from "@/lib/plural"
import { useTheme } from "@/theme/use-theme"
import { EditorSheet, SheetList, SheetRow, SheetSearch } from "./sheet"
import type { EditorGroup } from "./use-editor-data"

export const WITH_PILL_HEIGHT = 44

export function WithPicker({
  adding,
  directory,
  error,
  groupId,
  groups,
  meId,
  onAddPerson,
  onChange,
  onQueryChange,
  onSelectGroup,
  people,
  peopleLoading,
  personIds,
  query,
}: {
  adding: boolean
  directory: Record<string, EditorPerson>
  error?: string | null
  groupId: string | null
  groups: EditorGroup[]
  meId: string
  onAddPerson: (name: string) => void
  onChange: (personIds: string[], groupId: string | null) => void
  onQueryChange: (query: string) => void
  onSelectGroup: (group: EditorGroup) => void
  people: EditorPerson[]
  peopleLoading: boolean
  personIds: readonly string[]
  query: string
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const trimmed = query.trim()
  const lower = trimmed.toLowerCase()

  const selected = useMemo(
    () =>
      personIds
        .map((personId) => directory[personId])
        .filter((person): person is EditorPerson => Boolean(person)),
    [directory, personIds]
  )
  const selectedIds = useMemo(() => new Set(personIds), [personIds])
  const activeGroup = groups.find((group) => group.id === groupId) ?? null
  const groupMembers = liveMembers(activeGroup?.members ?? [])
  const memberIds = useMemo(
    () => new Set(groupMembers.map((member) => member.id)),
    [groupMembers]
  )
  const visiblePeople = selected.filter((person) => !memberIds.has(person.id))

  const groupMatches = pickerGroups(groups, groupId)
    .filter((group) => group.id !== groupId)
    .filter((group) => lower === "" || group.name.toLowerCase().includes(lower))
    .slice(0, 4)
  const peopleMatches = people
    .filter(
      (person) =>
        lower === "" ||
        person.name.toLowerCase().includes(lower) ||
        (person.email ?? "").toLowerCase().includes(lower)
    )
    .slice(0, 12)
  const canCreate =
    trimmed !== "" &&
    !adding &&
    !people.some(
      (person) =>
        person.name.toLowerCase() === lower ||
        (person.email ?? "").toLowerCase() === lower
    )

  const togglePerson = (personId: string) => {
    if (selectedIds.has(personId)) {
      onChange(
        personIds.filter((candidate) => candidate !== personId),
        groupId
      )
      return
    }
    onChange([...personIds, personId], groupId)
  }

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {activeGroup ? (
          <Chip
            label={
              activeGroup.name +
              " \u00b7 " +
              pluralize(groupMembers.length, "person", "people")
            }
            onRemove={() => onChange([...personIds], null)}
            removeLabel={`Remove ${activeGroup.name}`}
          />
        ) : null}
        {visiblePeople.map((person) => (
          <Chip
            key={person.id}
            label={displayName(person, meId)}
            onRemove={() => togglePerson(person.id)}
            removeLabel={`Remove ${displayName(person, meId)}`}
          />
        ))}
        <Pressable
          accessibilityLabel="Choose who this is with"
          accessibilityRole="button"
          onPress={() => setOpen(true)}
          style={({ pressed }) => ({
            alignItems: "center",
            backgroundColor: colors.card,
            borderColor: error ? colors.owe : colors.border,
            borderRadius: 999,
            borderWidth: 1,
            flexDirection: "row",
            gap: 6,
            minHeight: WITH_PILL_HEIGHT,
            opacity: pressed ? 0.6 : 1,
            paddingHorizontal: 12,
          })}
        >
          <Ionicons color={colors.accent} name="person-add-outline" size={16} />
          <AppText tone="accent" variant="small">
            {activeGroup === null && selected.length === 0
              ? "Who is this with?"
              : "Change"}
          </AppText>
        </Pressable>
      </View>
      {error ? (
        <AppText tone="owe" variant="caption">
          {error}
        </AppText>
      ) : personIds.length === 0 ? (
        <AppText tone="muted" variant="caption">
          Choose at least one person.
        </AppText>
      ) : null}

      <EditorSheet
        onClose={() => {
          setOpen(false)
          onQueryChange("")
        }}
        title="With"
        visible={open}
      >
        <SheetSearch
          onChangeText={onQueryChange}
          placeholder="Search people or groups"
          value={query}
        />
        <SheetList>
          {groupMatches.length > 0 ? (
            <View style={{ gap: 6 }}>
              <AppText tone="muted" variant="caption">
                Groups
              </AppText>
              {groupMatches.map((group) => (
                <SheetRow
                  key={group.id}
                  label={group.name}
                  meta={pluralize(
                    liveMembers(group.members).length,
                    "person",
                    "people"
                  )}
                  onPress={() => {
                    onSelectGroup(group)
                    onQueryChange("")
                    setOpen(false)
                  }}
                  right={
                    <Ionicons
                      color={colors.muted}
                      name="people-outline"
                      size={20}
                    />
                  }
                />
              ))}
            </View>
          ) : null}

          <View style={{ gap: 6 }}>
            <AppText tone="muted" variant="caption">
              People
            </AppText>
            {peopleMatches.length === 0 ? (
              <AppText tone="muted" variant="small">
                {peopleLoading ? "Searching\u2026" : "No people found."}
              </AppText>
            ) : null}
            {peopleMatches.map((person) => {
              const selectedPerson = selectedIds.has(person.id)
              return (
                <SheetRow
                  key={person.id}
                  label={displayName(person, meId)}
                  onPress={() => togglePerson(person.id)}
                  right={
                    <Avatar
                      id={person.id}
                      isPlaceholder={person.isPlaceholder}
                      name={person.name}
                      size={34}
                    />
                  }
                  selected={selectedPerson}
                  subtitle={
                    person.isPlaceholder
                      ? "placeholder"
                      : (person.email ?? undefined)
                  }
                />
              )
            })}
            {canCreate ? (
              <SheetRow
                label={`Add ${trimmed} as a friend`}
                onPress={() => onAddPerson(trimmed)}
                right={
                  <Ionicons
                    color={colors.muted}
                    name="add-circle-outline"
                    size={20}
                  />
                }
              />
            ) : null}
          </View>
        </SheetList>
      </EditorSheet>
    </View>
  )
}
