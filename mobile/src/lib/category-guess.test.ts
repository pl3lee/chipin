import { describe, expect, it } from "vitest"

import { guessCategory } from "./category-guess"

describe("guessCategory", () => {
  it.each([
    ["Uber to the airport", "taxi"],
    ["Lyft home", "taxi"],
    ["Airbnb in Lisbon", "lodging"],
    ["Hotel Ibis", "lodging"],
    ["Costco run", "groceries"],
    ["Weekly groceries", "groceries"],
    ["Netflix", "subscriptions"],
    ["Amazon Prime", "subscriptions"],
    ["Pizza night", "dining"],
    ["Dinner at Lupa", "dining"],
    ["Beer with Sam", "drinks"],
    ["Bar tab", "drinks"],
    ["Gas", "fuel"],
    ["Rent", "rent"],
    ["Hydro", "utilities"],
    ["Water bill for March", "utilities"],
    ["Gas bill", "utilities"],
    ["Phone bill", "internet"],
    ["Car insurance", "insurance"],
    ["Gym membership", "sports"],
    ["Movie tickets", "entertainment"],
    ["Plane tickets", "flights"],
    ["Bus tickets", "transit"],
    ["Parking ticket", "parking"],
    ["Whole Foods", "groceries"],
    ["Home Depot", "maintenance"],
    ["School supplies", "education"],
    ["Trash bags", "household"],
    ["Dog food", "pets"],
    ["Bed and breakfast", "lodging"],
    ["Bar soap", "household"],
    ["Two coffees", "coffee"],
    ["Sneakers", "clothing"],
    ["Diapers from the pharmacy", "medical"],
    ["Misc", "general"],
    ["Payment to Bob", "general"],
    ["", "general"],
  ])("guesses %s as %s", (description, category) => {
    expect(guessCategory(description)).toBe(category)
  })

  it("matches whole words only", () => {
    expect(guessCategory("Barbecue")).toBe("general")
    expect(guessCategory("Barber visit")).toBe("general")
  })

  it("prefers the longest phrase over a shorter one", () => {
    expect(guessCategory("Gas bill")).toBe("utilities")
    expect(guessCategory("Gas station")).toBe("fuel")
  })
})
