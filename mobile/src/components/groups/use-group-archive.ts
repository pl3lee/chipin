import {
  archivedGroupMessage,
  unarchivedGroupMessage,
} from "@chipin/core/group-archive"
import { useQueryClient } from "@tanstack/react-query"

import { useToast } from "@/components/toast"
import {
  usePostV1GroupsByGroupIdArchive,
  usePostV1GroupsByGroupIdUnarchive,
} from "@/generated/api/client"
import { describeError } from "@/lib/errors"

export function useGroupArchive(group: { id: string; name: string }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const archive = usePostV1GroupsByGroupIdArchive()
  const unarchive = usePostV1GroupsByGroupIdUnarchive()

  const setArchived = async (archived: boolean) => {
    try {
      if (archived) {
        await archive.mutateAsync({ groupId: group.id })
      } else {
        await unarchive.mutateAsync({ groupId: group.id })
      }
      void queryClient.invalidateQueries()
      if (archived) {
        toast.show({
          actions: [
            {
              label: "Undo",
              onPress: () => void setArchived(false),
            },
          ],
          message: archivedGroupMessage(group.name),
        })
      } else {
        toast.show({ message: unarchivedGroupMessage(group.name) })
      }
    } catch (error) {
      toast.show({ message: describeError(error) })
    }
  }

  return {
    isPending: archive.isPending || unarchive.isPending,
    setArchived,
  }
}
