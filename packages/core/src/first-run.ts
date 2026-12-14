export const ABOUT_YOU_TITLE = "About you"
export const ABOUT_YOU_BODY =
  "The name on your expenses, and the currency new groups start in."
export const ABOUT_YOU_FOOTER = "You can change these in Settings."
export const NOTIFY_EXPENSE_LABEL = "Notify me when someone adds an expense"

export const FINISH_SETUP_TITLE = "Finish setting up"
export const FINISH_SETUP_BODY = "Add your name and default currency."
export const FINISH_SETUP_BUTTON = "Finish setting up"
export const FINISH_SETUP_DISMISS_LABEL = "Dismiss finish setting up"

export const ADD_FRIEND_PARAM = "addFriend"
export const ADD_FRIEND_VALUE = "1"

export const addFriendQuery = (): string =>
  ADD_FRIEND_PARAM + "=" + ADD_FRIEND_VALUE

export const addFriendRequested = (
  value: string | string[] | null | undefined
): boolean => value === ADD_FRIEND_VALUE
