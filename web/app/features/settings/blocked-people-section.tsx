import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { PersonAvatar } from "~/components/person-avatar"
import { Button } from "~/components/ui/button"
import { SettingsSection } from "~/features/settings/settings-section"
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1BlocksPersonId,
  useGetV1Blocks,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

export function BlockedPeopleSection() {
  const queryClient = useQueryClient()
  const query = useGetV1Blocks()
  const unblock = useDeleteV1BlocksPersonId()
  const people = successData(query.data?.data)?.blocked ?? []
  const doUnblock = async (id: string, name: string) => {
    try {
      await unblock.mutateAsync({ personId: id })
      await queryClient.invalidateQueries()
      toast.success(`Unblocked ${name}.`)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }
  return (
    <SettingsSection title="Blocked people">
      {query.isPending ? (
        <p className="text-muted-foreground text-sm">Loading blocked people…</p>
      ) : query.isError ? (
        <div className="flex items-center gap-3">
          <p className="text-muted-foreground text-sm">
            {errorMessage(query.error)}
          </p>
          <Button onClick={() => void query.refetch()} variant="outline">
            Try again
          </Button>
        </div>
      ) : people.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          You haven&apos;t blocked anyone. Block someone from their comment or
          their page.
        </p>
      ) : (
        <ul className="divide-y divide-border border-border border-t">
          {people.map((person) => (
            <li className="flex items-center gap-3 py-3" key={person.id}>
              <PersonAvatar
                id={person.id}
                isPlaceholder={person.is_placeholder}
                name={person.name}
              />
              <span className="min-w-0 flex-1 truncate font-medium text-sm">
                {person.name}
              </span>
              <Button
                disabled={unblock.isPending}
                onClick={() => void doUnblock(person.id, person.name)}
                size="sm"
                variant="outline"
              >
                Unblock
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  )
}
