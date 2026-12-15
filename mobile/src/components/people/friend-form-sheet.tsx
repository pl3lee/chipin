import {
  addFriendBody,
  type FriendFormErrors,
  type FriendInput,
  friendAddedMessage,
  validateFriendInput,
} from "@chipin/core/friend-form"
import type { Person } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Alert, View } from "react-native"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { TextField } from "@/components/text-field"
import { useToast } from "@/components/toast"
import {
  usePatchV1PeopleByPersonId,
  usePostV1Friends,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"

import { Sheet } from "./sheet"

export function FriendFormSheet({
  onClose,
  person,
  visible,
}: {
  onClose: () => void
  person?: Person
  visible: boolean
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const createFriend = usePostV1Friends()
  const updatePerson = usePatchV1PeopleByPersonId()
  const [input, setInput] = useState<FriendInput>({ email: "", name: "" })
  const [errors, setErrors] = useState<FriendFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  const editing = person !== undefined

  useEffect(() => {
    if (!visible) {
      return
    }
    setInput({ email: person?.email ?? "", name: person?.name ?? "" })
    setErrors({})
    setFormError(null)
  }, [person?.email, person?.name, visible])

  const finishClose = () => {
    setInput({ email: "", name: "" })
    setErrors({})
    setFormError(null)
    onClose()
  }

  const requestClose = () => {
    const hasUnsavedFriend =
      !editing && (input.name.trim() !== "" || input.email.trim() !== "")
    if (hasUnsavedFriend) {
      Alert.alert("Discard this friend?", "Your changes will be lost.", [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: finishClose },
      ])
      return
    }
    finishClose()
  }

  const submit = async () => {
    const nextErrors = validateFriendInput(input)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    setFormError(null)
    let addedMessage: string | null = null
    try {
      if (person) {
        await updatePerson.mutateAsync({
          data: {
            email: input.email.trim(),
            name: input.name.trim(),
          },
          personId: person.id,
        })
        await queryClient.invalidateQueries()
        Alert.alert("Details updated")
      } else {
        const created = await createFriend.mutateAsync({
          data: addFriendBody(input),
        })
        const createdPerson = successData(created.data)
        await queryClient.invalidateQueries()
        addedMessage = friendAddedMessage(
          createdPerson?.name ?? input.name.trim()
        )
      }
      finishClose()
      if (addedMessage !== null) {
        toast.show({ check: true, message: addedMessage })
      }
    } catch (error) {
      setFormError(describeError(error))
    }
  }

  const saving = createFriend.isPending || updatePerson.isPending

  return (
    <Sheet
      onClose={requestClose}
      title={editing ? "Edit details" : "Add a friend"}
      visible={visible}
    >
      <TextField
        autoCapitalize="words"
        autoFocus={!editing}
        error={errors.name}
        hint="This is the name on their expenses and balances."
        label="Name"
        maxLength={80}
        onChangeText={(value) => {
          setInput((current) => ({ ...current, name: value }))
          setErrors((current) => ({ ...current, name: undefined }))
        }}
        placeholder="Sam Rivera"
        value={input.name}
      />

      <TextField
        error={errors.email}
        hint={
          editing
            ? "With the right email they can sign in and take over this placeholder."
            : "With an email, an existing ChipIn member is added straight to your friends."
        }
        keyboardType="email-address"
        label="Email (optional)"
        onChangeText={(value) => {
          setInput((current) => ({ ...current, email: value }))
          setErrors((current) => ({ ...current, email: undefined }))
        }}
        placeholder="sam@example.com"
        value={input.email}
      />

      {formError ? <ErrorNotice message={formError} /> : null}

      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <Button
          disabled={saving}
          label="Cancel"
          onPress={requestClose}
          variant="ghost"
        />
        <Button
          label={editing ? "Save details" : "Add friend"}
          loading={saving}
          onPress={() => void submit()}
          style={{ flex: 1 }}
        />
      </View>
    </Sheet>
  )
}
