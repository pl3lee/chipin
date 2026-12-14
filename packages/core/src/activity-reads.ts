import { nextUnreadCount, setActivitiesRead } from "./activity"
import type { ActivityBody } from "./generated/model"

export type ActivityReadsAdapter = {
  cancel: () => Promise<void>
  patchFeeds: (fn: (pages: ActivityBody[][]) => ActivityBody[][]) => void
  patchCount: (fn: (count: number) => number) => void
  post: (ids: readonly string[] | null, keepalive: boolean) => Promise<void>
  refresh: () => void
}

export class ActivityReads {
  readonly #adapter: ActivityReadsAdapter
  #pending = 0
  #waiters: Array<() => void> = []

  constructor(adapter: ActivityReadsAdapter) {
    this.#adapter = adapter
  }

  markRead(
    ids: readonly string[],
    options?: { keepalive?: boolean }
  ): Promise<void> {
    return this.#send(ids, options?.keepalive ?? false)
  }

  markAll(options?: { keepalive?: boolean }): Promise<void> {
    return this.#send(null, options?.keepalive ?? false)
  }

  whenIdle(): Promise<void> {
    if (this.#pending === 0) {
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      this.#waiters.push(resolve)
    })
  }

  async #send(
    ids: readonly string[] | null,
    keepalive: boolean
  ): Promise<void> {
    if (ids !== null && ids.length === 0) {
      return
    }
    this.#pending += 1
    try {
      await this.#adapter.cancel()
      const idSet = ids === null ? null : new Set(ids)
      const flipped: string[] = []
      const seen = new Set<string>()
      this.#adapter.patchFeeds((pages) => {
        const result = setActivitiesRead(pages, idSet)
        for (const id of result.flipped) {
          if (!seen.has(id)) {
            seen.add(id)
            flipped.push(id)
          }
        }
        return result.pages
      })
      this.#adapter.patchCount((count) =>
        nextUnreadCount(count, idSet, flipped.length)
      )
      await this.#adapter.post(ids, keepalive)
    } catch {
      // The refresh below shows the server truth.
    }
    this.#pending -= 1
    if (this.#pending === 0) {
      this.#adapter.refresh()
      const waiters = this.#waiters
      this.#waiters = []
      for (const resolve of waiters) {
        resolve()
      }
    }
  }
}
