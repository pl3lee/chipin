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
  deleteAccountReducer,
  initialDeleteAccountState,
} from "@/lib/account-delete"
import { describeError } from "@/lib/errors"
import { endSession } from "@/session/lifecycle"

export default function DeleteAccountScreen() {
  const router = useRouter()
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
      await deleteAccount.mutateAsync({
        data: { confirm: DELETE_ACCOUNT_CONFIRM_WORD },
      })
      dispatch({ type: "deleted" })
      await endSession("account-deleted")
    } catch (caught) {
      dispatch({ message: describeError(caught), type: "failed" })
    }
  }

  const busy = state.phase === "deleting" || state.phase === "deleted"

  return (
    <Screen>
      <ScreenHeader onBack={busy ? undefined : goBack} title="Delete account" />

      <View style={{ gap: 8 }}>
        <AppText accessibilityRole="header" variant="heading">
          Deleted
        </AppText>
        <AppText tone="muted">
          Your name, email, photo, sign-in methods, connected agents and
          recurring schedules are removed. You are signed out everywhere.
        </AppText>
        <AppText tone="muted">
          Groups nobody else ever shared are deleted with their expenses.
        </AppText>
      </View>

      <View style={{ gap: 8 }}>
        <AppText accessibilityRole="header" variant="heading">
          Kept for others
        </AppText>
        <AppText tone="muted">
          Shared groups, expenses, payments and comments keep their history.
          Other people's balances stay the same.
        </AppText>
        <AppText tone="muted">
          You stay in shared groups as{" "}
          <AppText tone="muted">Deleted user</AppText>. Someone you owe can
          still record a payment to settle up.
        </AppText>
      </View>

      <View style={{ gap: 8 }}>
        <AppText accessibilityRole="header" variant="heading">
          This deletes your account for good.
        </AppText>
        <AppText tone="muted">
          You cannot undo this. If you sign up again with the same account, you
          start fresh.
        </AppText>
      </View>

      {state.error ? <ErrorNotice message={state.error} /> : null}

      <TextField
        autoCapitalize="characters"
        editable={!busy}
        label={`Type ${DELETE_ACCOUNT_CONFIRM_WORD} in capitals to confirm`}
        onChangeText={(confirmation) =>
          dispatch({ confirmation, type: "confirmationChanged" })
        }
        onSubmitEditing={() => void submit()}
        placeholder={`Type ${DELETE_ACCOUNT_CONFIRM_WORD}`}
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
