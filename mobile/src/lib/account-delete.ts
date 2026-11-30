export const DELETE_ACCOUNT_CONFIRM_WORD = "DELETE"

export const DELETED_ACCOUNT_NOTICE = "Your account was deleted."

// DeleteAccountPhase walks the confirmation screen from typing to the deleted
// account: only "deleting" locks the screen, and only "failed" leaves a message.
export type DeleteAccountPhase =
  | "confirming"
  | "failed"
  | "deleting"
  | "deleted"

export type DeleteAccountState = {
  confirmation: string
  error: string | null
  phase: DeleteAccountPhase
}

export type DeleteAccountEvent =
  | { type: "confirmationChanged"; confirmation: string }
  | { type: "submit" }
  | { type: "failed"; message: string }
  | { type: "deleted" }

export const initialDeleteAccountState: DeleteAccountState = {
  confirmation: "",
  error: null,
  phase: "confirming",
}

export const deleteAccountReducer = (
  state: DeleteAccountState,
  event: DeleteAccountEvent
): DeleteAccountState => {
  switch (event.type) {
    case "confirmationChanged":
      return {
        ...state,
        confirmation: event.confirmation,
        error: null,
        // Editing after a failure is the retry: the screen is confirmable again.
        phase: state.phase === "failed" ? "confirming" : state.phase,
      }
    case "submit":
      return { ...state, error: null, phase: "deleting" }
    case "failed":
      return { ...state, error: event.message, phase: "failed" }
    case "deleted":
      return { ...state, error: null, phase: "deleted" }
  }
}

// canSubmitDeleteAccount is what disables the destructive button: the word has
// to match exactly, and nothing can be submitted twice.
export const canSubmitDeleteAccount = (state: DeleteAccountState): boolean =>
  state.phase === "confirming" &&
  state.confirmation === DELETE_ACCOUNT_CONFIRM_WORD
