import type { Person } from "@chipin/core/generated/model"
import { Plus, Search } from "lucide-react"
import { useState } from "react"
import { PersonAvatar } from "~/components/person-avatar"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "~/components/ui/input-group"
import { useGetV1People } from "~/generated/api/client"

import { useDebouncedValue } from "~/hooks/use-debounced-value"

export type PersonSearchProps = {
  disabled?: boolean
  excludeIds?: readonly string[]
  inputId?: string
  onCreate: (name: string) => void
  onSelect: (person: Person) => void
  placeholder?: string
}

export function PersonSearch({
  disabled = false,
  excludeIds,
  inputId,
  onCreate,
  onSelect,
  placeholder = "Search people by name or email",
}: PersonSearchProps) {
  const [query, setQuery] = useState("")
  const typed = query.trim()
  const debounced = useDebouncedValue(typed, 200)
  const peopleQuery = useGetV1People(
    { q: debounced },
    { query: { enabled: debounced.length > 0 } }
  )
  const excluded = new Set(excludeIds ?? [])
  const people =
    peopleQuery.data?.status === 200
      ? (peopleQuery.data.data.people ?? []).filter(
          (person) => !excluded.has(person.id)
        )
      : []

  const reset = () => setQuery("")

  const select = (person: Person) => {
    onSelect(person)
    reset()
  }

  const create = () => {
    if (typed.length === 0) {
      return
    }

    onCreate(typed)
    reset()
  }

  return (
    <div>
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          autoComplete="off"
          disabled={disabled}
          id={inputId}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") {
              return
            }

            event.preventDefault()
            if (people.length > 0 && typed.length > 0) {
              select(people[0])
            } else {
              create()
            }
          }}
          placeholder={placeholder}
          value={query}
        />
      </InputGroup>

      {typed.length > 0 && (
        <div className="mt-2 overflow-hidden rounded-lg border border-border bg-popover">
          {people.length > 0 && (
            <ul className="max-h-52 overflow-y-auto p-1">
              {people.map((person) => (
                <li key={person.id}>
                  <button
                    className="flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                    onClick={() => select(person)}
                    type="button"
                  >
                    <PersonAvatar
                      id={person.id}
                      isPlaceholder={person.is_placeholder}
                      name={person.name}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {person.name}
                      </span>
                      <span className="block truncate text-muted-foreground text-xs">
                        {person.email ?? "Placeholder"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button
            className="flex w-full items-center gap-2.5 border-border border-t px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            onClick={create}
            type="button"
          >
            <span className="inline-flex size-6 items-center justify-center rounded-full border border-border border-dashed text-muted-foreground">
              <Plus className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 break-words">
              <span className="block font-medium">
                Add {typed} as a placeholder
              </span>
              <span className="block text-muted-foreground text-xs">
                They can join later.
              </span>
            </span>
          </button>

          {peopleQuery.isFetching && people.length === 0 && (
            <p className="border-border border-t px-3 py-2 text-muted-foreground text-xs">
              Searching...
            </p>
          )}
        </div>
      )}
    </div>
  )
}
