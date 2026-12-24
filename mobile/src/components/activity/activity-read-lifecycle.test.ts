import {
  ActivityReads,
  type ActivityReadsAdapter,
} from "@chipin/core/activity-reads"
import type { ActivityBody } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import {
  activityTabTransition,
  isActivityTabSelected,
  noteCommittedActivityFeed,
} from "./activity-read-lifecycle"

const row = (id: string, read = false): ActivityBody => ({
  actor: {
    avatar_url: "",
    email: null,
    id: "actor-1",
    is_deleted: false,
    is_placeholder: false,
    name: "Sam Rivera",
  },
  created_at: "2026-11-26T15:30:00.000Z",
  expense_id: null,
  group_id: null,
  group_name: "",
  id,
  kind: "expense_created",
  my_effect_minor: 0,
  payload: {},
  read,
  via_agent: false,
})

const adapterFor = () => {
  const posts: Array<readonly string[] | null> = []
  const adapter: ActivityReadsAdapter = {
    cancel: () => Promise.resolve(),
    patchCount: () => undefined,
    patchFeeds: () => undefined,
    post: async (ids) => {
      posts.push(ids)
    },
    refresh: () => undefined,
    refreshFeed: () => undefined,
  }
  return { adapter, posts }
}

describe("activity read lifecycle", () => {
  it("recognizes only the activity tab as selected", () => {
    expect(
      isActivityTabSelected({
        index: 1,
        routes: [{ name: "index" }, { name: "activity" }],
      })
    ).toBe(true)
    expect(
      isActivityTabSelected({
        index: 0,
        routes: [{ name: "index" }, { name: "activity" }],
      })
    ).toBe(false)
    expect(isActivityTabSelected(undefined)).toBe(false)
  })

  it("flushes on tab departure and invalidates on arrival, never on unrelated state changes", () => {
    expect(activityTabTransition(true, true)).toEqual({
      flush: false,
      invalidate: false,
    })
    expect(activityTabTransition(true, false)).toEqual({
      flush: true,
      invalidate: false,
    })
    expect(activityTabTransition(false, true)).toEqual({
      flush: false,
      invalidate: true,
    })
    expect(activityTabTransition(false, false)).toEqual({
      flush: false,
      invalidate: false,
    })
  })

  it("notes only the committed active feed while selected and flushes only those rows", async () => {
    const { adapter, posts } = adapterFor()
    const reads = new ActivityReads(adapter)

    noteCommittedActivityFeed(reads, [row("active-1")], true)
    noteCommittedActivityFeed(reads, [row("other-filter-1")], false)
    noteCommittedActivityFeed(reads, [row("already-read", true)], true)
    await reads.markShownRead()

    expect(posts).toEqual([["active-1"]])
  })
})
