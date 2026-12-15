import type { AddFriendRequestBody } from "./generated/model"

export type FriendInput = {
  email: string
  name: string
}

export type FriendFormErrors = {
  email?: string
  name?: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const validateFriendInput = (input: FriendInput): FriendFormErrors => {
  const errors: FriendFormErrors = {}
  const name = input.name.trim()

  if (name.length === 0) {
    errors.name = "Enter a name."
  } else if (name.length > 80) {
    errors.name = "Keep the name under 80 characters."
  }

  const email = input.email.trim()
  if (email.length > 0 && !EMAIL_PATTERN.test(email)) {
    errors.email = "Enter a valid email address."
  }

  return errors
}

export const friendFormIsDirty = (input: FriendInput): boolean =>
  input.name.trim() !== "" || input.email.trim() !== ""

export const friendDiscardCopy = {
  body: "Your changes will be lost.",
  cancel: "Keep editing",
  confirm: "Discard",
  title: "Discard this friend?",
} as const

export const friendAddedMessage = (name: string): string =>
  `${name.trim()} is on your list. Add an expense with them, or share an invite so they can sign in.`

export const addFriendBody = (input: FriendInput): AddFriendRequestBody => {
  const email = input.email.trim()

  return {
    name: input.name.trim(),
    ...(email.length > 0 ? { email } : {}),
  }
}
