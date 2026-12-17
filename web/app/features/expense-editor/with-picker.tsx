import { groupSuggestions, liveMembers } from "@chipin/core/expense-editor"
import type { EditorPerson } from "@chipin/core/person"
import { displayName } from "@chipin/core/person"
import { Plus, Search, UsersRound, X } from "lucide-react"
import { useMemo, useState } from "react"
import { PersonAvatar } from "~/components/person-avatar"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { pluralize } from "~/lib/plural"
import { cn } from "~/lib/utils"
import type { EditorGroup } from "./use-editor-data"

export type WithPickerProps = {
  directory: Record<string, EditorPerson>
  groups: EditorGroup[]
  adding: boolean
  error?: string | null
  groupId: string | null
  meId: string
  onAddPerson: (name: string) => void
  onChange: (personIds: string[], groupId: string | null) => void
  onQueryChange: (query: string) => void
  onSelectGroup: (group: EditorGroup) => void
  people: EditorPerson[]
  peopleLoading: boolean
  personIds: readonly string[]
  query: string
}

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
}: WithPickerProps) {
  const [focused, setFocused] = useState(false)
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
  const groupMembers = useMemo(
    () => liveMembers(activeGroup?.members ?? []),
    [activeGroup]
  )
  const memberIds = useMemo(
    () => new Set(groupMembers.map((member) => member.id)),
    [groupMembers]
  )
  const visiblePeople = selected.filter((person) => !memberIds.has(person.id))

  const groupMatches = useMemo(
    () =>
      groupSuggestions(groups, groupId)
        .filter(
          (group) => lower === "" || group.name.toLowerCase().includes(lower)
        )
        .slice(0, 4),
    [groupId, groups, lower]
  )
  const peopleMatches = useMemo(
    () =>
      people
        .filter((person) => !selectedIds.has(person.id))
        .filter(
          (person) =>
            lower === "" ||
            person.name.toLowerCase().includes(lower) ||
            (person.email ?? "").toLowerCase().includes(lower)
        )
        .slice(0, 6),
    [lower, people, selectedIds]
  )
  const canCreate =
    trimmed !== "" &&
    !adding &&
    !people.some(
      (person) =>
        person.name.toLowerCase() === lower ||
        (person.email ?? "").toLowerCase() === lower
    )

  const showSuggestions = focused || trimmed !== ""

  return (
    <div className="space-y-2">
      <div
        className={cn(
          "flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input bg-card bg-clip-padding px-1.5 py-1.5 transition-[color,border-color,box-shadow] focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/25",
          error && "border-destructive"
        )}
      >
        {activeGroup ? (
          <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-accent py-0 pr-1 pl-2.5 font-medium text-accent-foreground text-xs">
            <UsersRound className="size-3.5" />
            {activeGroup.name} ·{" "}
            {pluralize(groupMembers.length, "person", "people")}
            <button
              aria-label={`Remove ${activeGroup.name}`}
              className="flex size-5 items-center justify-center rounded-full hover:bg-background/60"
              onClick={() => onChange([...personIds], null)}
              type="button"
            >
              <X className="size-3" />
            </button>
          </span>
        ) : null}
        {visiblePeople.map((person) => (
          <span
            className="inline-flex h-7 items-center gap-1.5 rounded-full bg-secondary py-0 pr-1 pl-1 font-medium text-secondary-foreground text-xs"
            key={person.id}
          >
            <PersonAvatar
              id={person.id}
              isPlaceholder={person.isPlaceholder}
              name={person.name}
              size="sm"
            />
            {displayName(person, meId)}
            <button
              aria-label={`Remove ${displayName(person, meId)}`}
              className="flex size-5 items-center justify-center rounded-full hover:bg-background/60"
              onClick={() =>
                onChange(
                  personIds.filter((personId) => personId !== person.id),
                  groupId
                )
              }
              type="button"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        <span className="flex min-w-24 flex-1 items-center gap-1.5">
          <Search className="ml-1 size-3.5 shrink-0 text-muted-foreground" />
          <Input
            aria-describedby={error ? "expense-with-error" : undefined}
            aria-invalid={error ? true : undefined}
            aria-label="With people or groups"
            className="h-7 flex-1 border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
            id="expense-with-input"
            onBlur={() => {
              window.setTimeout(() => setFocused(false), 120)
            }}
            onChange={(event) => onQueryChange(event.target.value)}
            onFocus={() => setFocused(true)}
            placeholder={
              activeGroup === null && selected.length === 0
                ? "Who is this with?"
                : ""
            }
            value={query}
          />
        </span>
      </div>
      {error ? (
        <p className="text-destructive text-xs" id="expense-with-error">
          {error}
        </p>
      ) : null}

      {showSuggestions ? (
        <div className="max-h-64 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-[0_18px_45px_-24px_oklch(0.22_0.01_75/0.45)]">
          {groupMatches.length > 0 ? (
            <div className="pb-1">
              <p className="px-2 pt-1 pb-1 font-medium text-muted-foreground text-xs">
                Groups
              </p>
              {groupMatches.map((group) => (
                <button
                  className="flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted"
                  key={group.id}
                  onClick={() => {
                    onSelectGroup(group)
                    setFocused(false)
                  }}
                  type="button"
                >
                  <span className="flex size-7 items-center justify-center rounded-md bg-tint-other text-tint-other-ink">
                    <UsersRound className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{group.name}</span>
                  <span className="text-muted-foreground text-xs">
                    {pluralize(
                      liveMembers(group.members).length,
                      "person",
                      "people"
                    )}
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          <p className="px-2 pt-1 pb-1 font-medium text-muted-foreground text-xs">
            People
          </p>
          {peopleMatches.length === 0 && !canCreate ? (
            <p className="px-2 py-1.5 text-muted-foreground text-sm">
              {peopleLoading ? "Searching…" : "No people found."}
            </p>
          ) : null}
          {peopleMatches.map((person) => (
            <button
              className="flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted"
              key={person.id}
              onClick={() => {
                onChange([...personIds, person.id], groupId)
                onQueryChange("")
              }}
              type="button"
            >
              <PersonAvatar
                id={person.id}
                isPlaceholder={person.isPlaceholder}
                name={person.name}
                size="md"
              />
              <span className="min-w-0 flex-1 truncate">
                {displayName(person, meId)}
                {person.email ? (
                  <span className="ml-2 text-muted-foreground text-xs">
                    {person.email}
                  </span>
                ) : null}
              </span>
              {person.isPlaceholder ? (
                <span className="text-muted-foreground text-xs">
                  placeholder
                </span>
              ) : null}
              <Plus className="size-3.5 text-muted-foreground" />
            </button>
          ))}
          {canCreate ? (
            <Button
              className="mt-1 w-full justify-start"
              disabled={adding}
              onClick={() => onAddPerson(trimmed)}
              size="sm"
              variant="ghost"
            >
              <Plus />
              Add {trimmed} as a friend
            </Button>
          ) : null}
        </div>
      ) : null}
      {personIds.length === 0 ? (
        <p className="text-destructive text-xs">Choose at least one person.</p>
      ) : null}
    </div>
  )
}
