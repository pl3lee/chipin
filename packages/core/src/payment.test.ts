import { describe, expect, it } from "vitest"

import type { Person } from "./generated/model"
import { paymentDetails } from "./payment"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const sender = person("sender", "Priya Nair")
const receiver = person("receiver", "Billy Lee")
const payment = {
  kind: "payment",
  payers: [{ paid_minor: 4500, person: sender }],
  shares: [{ owed_minor: 4500, person: receiver, value: "" }],
}

describe("paymentDetails", () => {
  it.each([
    [receiver.id, "You received"],
    [sender.id, "You paid"],
    ["another-group-member", null],
  ])("describes the payment for %s", (meId, amountLabel) => {
    expect(paymentDetails(payment, meId)).toEqual({
      amountLabel,
      receiver,
      sender,
    })
  })

  it("leaves expense detail to its usual renderer", () => {
    expect(
      paymentDetails({ ...payment, kind: "expense" }, receiver.id)
    ).toBeNull()
  })

  it("shows a payment without assigning missing people", () => {
    expect(
      paymentDetails(
        { kind: "payment", payers: null, shares: null },
        receiver.id
      )
    ).toEqual({ amountLabel: null, receiver: null, sender: null })
  })
})
