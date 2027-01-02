# Client state

Keep React state minimal. Derive values in render, handle actions in events, reset with keys or guarded state transitions, subscribe to external stores with stable snapshots and release resources on unmount. Use framework lifecycle APIs for navigation, query data and native resources. Use layout effects only for genuine commit-time UI work such as measuring, focusing or synchronously securing sensitive views. No React useEffect, aliases, substitutes that merely rename it, or side effects during render. Preserve SSR, accessibility, cleanup and account isolation.

## Optimistic edits

When a change edits data the server already has, keep only what the server confirmed in the query cache. Hold unsaved changes beside it and apply them in render, so a refetch cannot undo them and a failed save only drops its own change. Cancel reads just before writing a confirmed response to the cache, and drop the unsaved change only after that write. Put the rules for pending, failed and saved changes in `@chipin/core`; `packages/core/src/item-claims.ts` is the example to follow.

## Expense comments

A comment adds a row with its own ID, so its optimistic row lives in the cached list.

On both clients, sending an expense comment clears the input immediately and displays one row with the signed-in person's usual avatar. Reconcile the optimistic row with the POST result by ID before refreshing. Keep a single authoritative list in the query cache, cancel conflicting reads, and preserve other rows on rollback. Never collapse repeated text. Restore a rejected draft without overwriting newer typing. A failed refresh after a successful send must not prompt a duplicate submission.

Keep the mobile composer visible as the keyboard opens and the list grows. Coordinate scrolling with keyboard motion and avoid clipping the thread or replaying scroll animations.
