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

const sender = person("sender", "Avery Brooks")
const receiver = person("receiver", "Billy Lee")
const third = person("third", "Sam Rivera")
const payment = {
  kind: "payment" as const,
  payers: [{ paid_minor: 12000, person: sender }],
  shares: [{ owed_minor: 12000, person: receiver, value: "" }],
}

describe("paymentDetails", () => {
  it("names a payment I received", () => {
    expect(paymentDetails(payment, receiver.id)).toEqual({
      effectLabel: "You received",
      effectTone: "owed",
      receiver,
      sender,
      title: "Avery paid you",
    })
  })

  it("names a payment I made", () => {
    expect(paymentDetails(payment, sender.id)).toEqual({
      effectLabel: "You paid",
      effectTone: "owe",
      receiver,
      sender,
      title: "You paid Billy",
    })
  })

  it("names a payment between two other people", () => {
    const betweenOthers = {
      kind: "payment" as const,
      payers: [{ paid_minor: 12000, person: sender }],
      shares: [{ owed_minor: 12000, person: third, value: "" }],
    }
    expect(paymentDetails(betweenOthers, receiver.id)).toEqual({
      effectLabel: null,
      effectTone: null,
      receiver: third,
      sender,
      title: "Avery paid Sam",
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
    ).toEqual({
      effectLabel: null,
      effectTone: null,
      receiver: null,
      sender: null,
      title: "Payment",
    })
  })

  it("never calls a received payment borrowed", () => {
    const details = paymentDetails(payment, receiver.id)
    expect(details?.effectLabel).not.toContain("borrowed")
    expect(details?.effectLabel).not.toContain("lent")
    expect(details?.title).not.toContain("borrow")
  })
})
