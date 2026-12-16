import { useQueryClient } from "@tanstack/react-query"
import { Alert } from "react-native"
import { useToast } from "@/components/toast"
import {
  useDeleteV1BlocksPersonId,
  usePostV1Blocks,
} from "@/generated/api/client"
import { describeError } from "@/lib/errors"

export function useBlockPerson() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const block = usePostV1Blocks()
  const unblock = useDeleteV1BlocksPersonId()

  const invalidate = () => queryClient.invalidateQueries()

  const unblockPerson = async (personId: string, name: string) => {
    try {
      await unblock.mutateAsync({ personId })
      await invalidate()
      toast.show({ message: `Unblocked ${name}.` })
    } catch (error) {
      toast.show({ message: describeError(error) })
    }
  }

  const confirmBlock = (personId: string, name: string) => {
    Alert.alert(
      `Block ${name}?`,
      `You won't see their comments, and neither of you can add the other to a new group or a new direct expense. Shared groups and balances stay, so you can still settle up. ${name} won't be told.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block",
          style: "destructive",
          onPress: () => {
            void block
              .mutateAsync({ data: { person_id: personId } })
              .then(async () => {
                await invalidate()
                toast.show({
                  message: `Blocked ${name}.`,
                  actions: [
                    {
                      label: "Undo",
                      onPress: () => unblockPerson(personId, name),
                    },
                  ],
                })
              })
              .catch((error: unknown) =>
                toast.show({ message: describeError(error) })
              )
          },
        },
      ]
    )
  }

  return { confirmBlock, unblock: unblockPerson }
}
