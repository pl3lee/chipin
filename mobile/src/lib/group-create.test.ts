import { describe, expect, it } from "vitest"

import {
  createWeightPayload,
  type DraftMember,
  memberPayload,
} from "./group-create"

const drafts: DraftMember[] = [
  { key: "me", type: "me" },
  {
    isPlaceholder: false,
    key: "ann",
    name: "Ann",
    personId: "p-ann",
    type: "person",
  },
  { email: " sam@example.com ", key: "sam", name: "Sam", type: "new" },
  { email: "", key: "sam2", name: "Sam", type: "new" },
]

describe("memberPayload", () => {
  it("sends people by id and placeholders by name, never me", () => {
    expect(memberPayload(drafts)).toEqual([
      { person_id: "p-ann" },
      { email: "sam@example.com", name: "Sam" },
      { name: "Sam" },
    ])
  })

  it("sends nothing for a group of just me", () => {
    expect(memberPayload([{ key: "me", type: "me" }])).toEqual([])
  })
})

describe("createWeightPayload", () => {
  const created = [
    { id: "p-me", name: "Alex" },
    { id: "p-ann", name: "Ann" },
    { id: "p-sam", name: "Sam" },
    { id: "p-sam2", name: "Sam" },
    { id: "p-zed", name: "Zed" },
  ]
  const weights = new Map([
    ["me", 2],
    ["ann", 3],
    ["sam", 5],
    ["sam2", 7],
  ])

  it("covers every created member, matching people by id and placeholders by name", () => {
    expect(createWeightPayload(created, drafts, "p-me", weights)).toEqual([
      { person_id: "p-me", weight: 2 },
      { person_id: "p-ann", weight: 3 },
      { person_id: "p-sam", weight: 5 },
      { person_id: "p-sam2", weight: 7 },
      { person_id: "p-zed", weight: 1 },
    ])
  })

  it("keeps the creator's weight when a placeholder has the creator's name", () => {
    const sameName: DraftMember[] = [
      { key: "me", type: "me" },
      { email: "", key: "alex2", name: "Alex", type: "new" },
    ]
    expect(
      createWeightPayload(
        [
          { id: "p-me", name: "Alex" },
          { id: "p-alex2", name: "Alex" },
        ],
        sameName,
        "p-me",
        new Map([
          ["me", 2],
          ["alex2", 1],
        ])
      )
    ).toEqual([
      { person_id: "p-me", weight: 2 },
      { person_id: "p-alex2", weight: 1 },
    ])
  })

  it("matches a member the server resolved by email to that draft's weight", () => {
    expect(
      createWeightPayload(
        [
          { id: "p-me", name: "Alex" },
          { email: "robert@example.com", id: "p-rob", name: "Robert" },
        ],
        [
          { key: "me", type: "me" },
          {
            email: " Robert@Example.com",
            key: "bob",
            name: "Bob",
            type: "new",
          },
        ],
        "p-me",
        new Map([["bob", 3]])
      )
    ).toEqual([
      { person_id: "p-me", weight: 1 },
      { person_id: "p-rob", weight: 3 },
    ])
  })

  it("falls back to one for anything it cannot match", () => {
    expect(createWeightPayload(created, [], "p-me", new Map())).toEqual(
      created.map((member) => ({ person_id: member.id, weight: 1 }))
    )
  })
})
