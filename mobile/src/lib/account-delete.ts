export const DELETE_ACCOUNT_CONFIRM_WORD = "DELETE"

export const DELETED_ACCOUNT_NOTICE = "Your account was deleted."

// Only "deleting" and "deleted" lock the screen.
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

// A failure keeps the word the person typed, so the button is a retry.
export const canSubmitDeleteAccount = (state: DeleteAccountState): boolean =>
  (state.phase === "confirming" || state.phase === "failed") &&
  state.confirmation === DELETE_ACCOUNT_CONFIRM_WORD
