import type { AddFriendRequestBody } from "@chipin/core/generated/model"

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

export const addFriendBody = (input: FriendInput): AddFriendRequestBody => {
  const email = input.email.trim()

  return {
    name: input.name.trim(),
    ...(email.length > 0 ? { email } : {}),
  }
}
