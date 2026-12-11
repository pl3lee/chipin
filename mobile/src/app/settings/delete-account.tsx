import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useReducer } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { useDeleteV1Me } from "@/generated/api/client"
import {
  canSubmitDeleteAccount,
  DELETE_ACCOUNT_CONFIRM_WORD,
  DELETED_ACCOUNT_NOTICE,
  deleteAccountReducer,
  initialDeleteAccountState,
} from "@/lib/account-delete"
import { describeError } from "@/lib/errors"
import { removePushDevice } from "@/notifications/push-devices"
import { markAccountDeleted } from "@/session/store"

const staysLines = [
  "Your name, email and photo are removed. Everything you shared stays: groups, expenses, payments and comments keep their history, and the people you shared them with keep the same balances.",
  "You stay in shared groups as Deleted user. Someone you owe can still record a payment to settle up.",
  "Groups nobody else ever shared are deleted with their expenses. Your connected agents and recurring expenses are removed, and you are signed out everywhere.",
  "You cannot undo this. You can sign up again later with the same account, and you start fresh.",
] as const

export default function DeleteAccountScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const deleteAccount = useDeleteV1Me()
  const [state, dispatch] = useReducer(
    deleteAccountReducer,
    initialDeleteAccountState
  )

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const submit = async () => {
    if (!canSubmitDeleteAccount(state)) {
      return
    }
    dispatch({ type: "submit" })
    try {
      await removePushDevice()
      await deleteAccount.mutateAsync({
        data: { confirm: DELETE_ACCOUNT_CONFIRM_WORD },
      })
      dispatch({ type: "deleted" })
      queryClient.clear()
      await markAccountDeleted(DELETED_ACCOUNT_NOTICE)
    } catch (caught) {
      dispatch({ message: describeError(caught), type: "failed" })
    }
  }

  const busy = state.phase === "deleting" || state.phase === "deleted"

  return (
    <Screen>
      <ScreenHeader onBack={busy ? undefined : goBack} title="Delete account" />

      <View style={{ gap: 8 }}>
        <AppText variant="heading">This deletes your account for good.</AppText>
        <AppText tone="muted">
          ChipIn keeps the records you shared so other people's balances stay
          correct. Here is what happens:
        </AppText>
      </View>

      <View style={{ gap: 10 }}>
        {staysLines.map((line) => (
          <View key={line} style={{ flexDirection: "row", gap: 8 }}>
            <AppText tone="muted">•</AppText>
            <AppText style={{ flex: 1 }} tone="muted" variant="small">
              {line}
            </AppText>
          </View>
        ))}
      </View>

      {state.error ? <ErrorNotice message={state.error} /> : null}

      <TextField
        autoCapitalize="characters"
        editable={!busy}
        hint="The word has to match exactly, in capitals."
        label={`Type ${DELETE_ACCOUNT_CONFIRM_WORD} to confirm`}
        onChangeText={(confirmation) =>
          dispatch({ confirmation, type: "confirmationChanged" })
        }
        onSubmitEditing={() => void submit()}
        returnKeyType="done"
        value={state.confirmation}
      />

      <Button
        disabled={!canSubmitDeleteAccount(state)}
        label={busy ? "Deleting…" : "Delete account"}
        loading={busy}
        onPress={() => void submit()}
        variant="destructive"
      />
    </Screen>
  )
}
