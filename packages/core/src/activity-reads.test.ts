import { describe, expect, it } from "vitest"

import { ActivityReads, type ActivityReadsAdapter } from "./activity-reads"
import type { ActivityBody } from "./generated/model"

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

type Deferred = {
  promise: Promise<void>
  resolve: () => void
  reject: (error: Error) => void
}

const deferred = (): Deferred => {
  let resolve: () => void = () => undefined
  let reject: (error: Error) => void = () => undefined
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, reject, resolve }
}

class FakeAdapter implements ActivityReadsAdapter {
  cancelled = 0
  count = 2
  pages: ActivityBody[][] = [[row("a1"), row("a2")]]
  posts: Array<{ ids: readonly string[] | null; keepalive: boolean }> = []
  refreshes = 0
  feedRefreshes = 0
  failPost = false
  pendingPost: Deferred | null = null

  cancel = async (): Promise<void> => {
    this.cancelled += 1
  }

  patchFeeds = (fn: (pages: ActivityBody[][]) => ActivityBody[][]): void => {
    this.pages = fn(this.pages)
  }

  patchCount = (fn: (count: number) => number): void => {
    this.count = fn(this.count)
  }

  post = async (
    ids: readonly string[] | null,
    keepalive: boolean
  ): Promise<void> => {
    this.posts.push({ ids, keepalive })
    if (this.pendingPost) {
      await this.pendingPost.promise
    }
    if (this.failPost) {
      throw new Error("write failed")
    }
  }

  refresh = (): void => {
    this.refreshes += 1
  }

  refreshFeed = (): void => {
    this.feedRefreshes += 1
  }

  reads = () => this.pages[0]?.map((item) => item.read)
}

describe("ActivityReads", () => {
  it("lowers the count by exactly the rows one open flipped", async () => {
    const adapter = new FakeAdapter()
    const reads = new ActivityReads(adapter)

    await reads.markRead(["a1"])

    expect(adapter.cancelled).toBe(1)
    expect(adapter.reads()).toEqual([true, false])
    expect(adapter.count).toBe(1)
    expect(adapter.posts).toEqual([{ ids: ["a1"], keepalive: false }])
    expect(adapter.refreshes).toBe(1)
  })

  it("mark all sets the count to zero and posts with no ids", async () => {
    const adapter = new FakeAdapter()
    const reads = new ActivityReads(adapter)

    await reads.markAll()

    expect(adapter.reads()).toEqual([true, true])
    expect(adapter.count).toBe(0)
    expect(adapter.posts).toEqual([{ ids: null, keepalive: false }])
    expect(adapter.refreshes).toBe(1)
  })

  it("rejects the manual write after refreshing when the post fails", async () => {
    const adapter = new FakeAdapter()
    adapter.failPost = true
    const reads = new ActivityReads(adapter)

    await expect(reads.markRead(["a1"])).rejects.toThrow("write failed")
    expect(adapter.refreshes).toBe(1)
  })

  it("reports server counts and refreshes the feed only on a rise", async () => {
    const adapter = new FakeAdapter()
    adapter.count = 5
    const reads = new ActivityReads(adapter)

    reads.serverCount(5)
    expect(adapter.feedRefreshes).toBe(0)
    reads.serverCount(5)
    expect(adapter.feedRefreshes).toBe(0)

    await reads.markRead(["a1"])
    expect(adapter.count).toBe(4)
    reads.serverCount(5)
    expect(adapter.feedRefreshes).toBe(0)

    reads.serverCount(6)
    expect(adapter.feedRefreshes).toBe(1)
    reads.serverCount(6)
    expect(adapter.feedRefreshes).toBe(1)
  })

  it("still refreshes once when the write fails", async () => {
    const adapter = new FakeAdapter()
    adapter.failPost = true
    const reads = new ActivityReads(adapter)

    await reads.markRead(["a1"]).catch(() => undefined)

    expect(adapter.refreshes).toBe(1)
    await expect(reads.whenIdle()).resolves.toBeUndefined()
  })

  it("refreshes once for two overlapping writes and idles after both", async () => {
    const adapter = new FakeAdapter()
    const gate = deferred()
    adapter.pendingPost = gate
    const reads = new ActivityReads(adapter)

    const first = reads.markRead(["a1"])
    const second = reads.markRead(["a2"])
    let idle = false
    const idlePromise = reads.whenIdle().then(() => {
      idle = true
    })
    await Promise.resolve()
    expect(idle).toBe(false)
    expect(adapter.refreshes).toBe(0)

    adapter.pendingPost = null
    gate.resolve()
    await Promise.all([first, second, idlePromise])

    expect(idle).toBe(true)
    expect(adapter.refreshes).toBe(1)
    expect(adapter.count).toBe(0)
  })

  it("flushes the union of unread rows shown across filter changes, then clears it", async () => {
    const adapter = new FakeAdapter()
    adapter.pages = [[row("a1"), row("a2")]]
    const reads = new ActivityReads(adapter)

    reads.noteShown([row("a1"), row("a2")])
    reads.noteShown([row("a2"), row("a3")])
    await reads.markShownRead()

    expect(adapter.posts).toEqual([
      { ids: ["a1", "a2", "a3"], keepalive: false },
    ])
    await reads.markShownRead()
    expect(adapter.posts).toHaveLength(1)
  })

  it("clears shown ids a manual open already sent", async () => {
    const adapter = new FakeAdapter()
    const reads = new ActivityReads(adapter)

    reads.noteShown([row("a1"), row("a2")])
    await reads.markRead(["a1"])
    await reads.markShownRead()

    expect(adapter.posts).toEqual([
      { ids: ["a1"], keepalive: false },
      { ids: ["a2"], keepalive: false },
    ])
  })

  it("does nothing for an empty id list", async () => {
    const adapter = new FakeAdapter()
    const reads = new ActivityReads(adapter)

    await reads.markRead([])

    expect(adapter.posts).toEqual([])
    expect(adapter.refreshes).toBe(0)
    expect(adapter.count).toBe(2)
  })
})
