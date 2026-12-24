import {
  addFriendBody,
  type FriendFormErrors,
  type FriendInput,
  friendAddedMessage,
  friendDiscardCopy,
  friendFormIsDirty,
  validateFriendInput,
} from "@chipin/core/friend-form"
import type { Person } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { type ComponentRef, useCallback, useRef, useState } from "react"
import { Keyboard, View } from "react-native"
import { Button } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import { ErrorNotice } from "@/components/error-notice"
import { TextField } from "@/components/text-field"
import { useToast } from "@/components/toast"
import {
  usePatchV1PeopleByPersonId,
  usePostV1Friends,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"

import { Sheet, useSheetScroll } from "./sheet"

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
  const sheetScroll = useSheetScroll()
  const createFriend = usePostV1Friends()
  const updatePerson = usePatchV1PeopleByPersonId()
  const [input, setInput] = useState<FriendInput>({ email: "", name: "" })
  const [errors, setErrors] = useState<FriendFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [discardOpen, setDiscardOpen] = useState(false)
  const formGeneration = useRef(0)
  const committedSession = useRef<string | null | undefined>(null)
  const [formSession, setFormSession] = useState<{
    open: boolean
    personId: string | undefined
  }>({
    open: false,
    personId: undefined,
  })

  const editing = person !== undefined

  if (formSession.open !== visible || formSession.personId !== person?.id) {
    setFormSession({ open: visible, personId: person?.id })
    if (!visible) {
      setDiscardOpen(false)
    } else {
      setInput({ email: person?.email ?? "", name: person?.name ?? "" })
      setErrors({})
      setFormError(null)
    }
  }

  // Generation advances only after a session commits, so an abandoned render
  // cannot invalidate a save that belongs to the committed session.
  const commitSession = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      if (node === null || !visible) {
        committedSession.current = null
        return
      }
      const sessionKey = person?.id
      if (committedSession.current === sessionKey) {
        return
      }
      committedSession.current = sessionKey
      formGeneration.current += 1
    },
    [person?.id, visible]
  )

  const finishClose = () => {
    setInput({ email: "", name: "" })
    setErrors({})
    setFormError(null)
    setDiscardOpen(false)
    onClose()
  }

  const saving = createFriend.isPending || updatePerson.isPending

  const requestClose = () => {
    if (saving) {
      return
    }
    if (!editing && friendFormIsDirty(input)) {
      setDiscardOpen(true)
      return
    }
    finishClose()
  }

  const requestSheetClose = () => {
    if (Keyboard.isVisible()) {
      Keyboard.dismiss()
      return
    }
    requestClose()
  }

  const submit = async () => {
    if (saving) {
      return
    }
    const nextErrors = validateFriendInput(input)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }

    setFormError(null)
    const generation = formGeneration.current
    let addedMessage: string | null = null
    let updated = false
    try {
      if (person) {
        await updatePerson.mutateAsync({
          data: {
            email: input.email.trim(),
            name: input.name.trim(),
          },
          personId: person.id,
        })
        updated = true
      } else {
        const created = await createFriend.mutateAsync({
          data: addFriendBody(input),
        })
        const createdPerson = successData(created.data)
        addedMessage = friendAddedMessage(
          createdPerson?.name ?? input.name.trim()
        )
      }
      await queryClient.invalidateQueries()
      if (formGeneration.current !== generation) {
        return
      }
      finishClose()
      if (updated) {
        toast.show({ check: true, message: "Details updated." })
      }
      if (addedMessage !== null) {
        toast.show({ check: true, message: addedMessage })
      }
    } catch (error) {
      if (formGeneration.current === generation) {
        setFormError(describeError(error))
      }
    }
  }

  return (
    <>
      <Sheet
        onClose={requestSheetClose}
        showClose={false}
        title={editing ? "Edit details" : "Add a friend"}
        visible={visible}
      >
        <View onLayout={sheetScroll?.remember("name")} ref={commitSession}>
          <TextField
            autoCapitalize="words"
            autoFocus={!editing}
            editable={!saving}
            error={errors.name}
            hint="This is the name on their expenses and balances."
            label="Name"
            maxLength={80}
            onBlur={sheetScroll?.releaseOnBlur("name")}
            onFocus={sheetScroll?.revealOnFocus("name")}
            onChangeText={(value) => {
              setInput((current) => ({ ...current, name: value }))
              setErrors((current) => ({ ...current, name: undefined }))
            }}
            placeholder="Sam Rivera"
            value={input.name}
          />
        </View>

        <View onLayout={sheetScroll?.remember("email")}>
          <TextField
            editable={!saving}
            error={errors.email}
            hint={
              editing
                ? "With the right email they can sign in and take over this placeholder."
                : "With an email, they can sign in and claim their history."
            }
            keyboardType="email-address"
            label="Email (optional)"
            onBlur={sheetScroll?.releaseOnBlur("email")}
            onFocus={sheetScroll?.revealOnFocus("email")}
            onChangeText={(value) => {
              setInput((current) => ({ ...current, email: value }))
              setErrors((current) => ({ ...current, email: undefined }))
            }}
            placeholder="sam@example.com"
            value={input.email}
          />
        </View>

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
      <ConfirmSheet
        cancelLabel={friendDiscardCopy.cancel}
        confirmLabel={friendDiscardCopy.confirm}
        destructive
        message={friendDiscardCopy.body}
        onCancel={() => setDiscardOpen(false)}
        onConfirm={finishClose}
        title={friendDiscardCopy.title}
        visible={discardOpen}
      />
    </>
  )
}
