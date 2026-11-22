import Link from "next/link";
import { redirect } from "next/navigation";
import type { CategoryDTO, ExpenseSummaryDTO, FriendsResponse, GroupSummaryDTO, Page, SavedSearchDTO } from "@chipin/contracts";
import { MessageSquare, Paperclip, Search as SearchIcon, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchControls, type FriendOption, type SearchFilters } from "./_components/search-controls";
import { categoryGlyph, type CategoryOption, type GroupOption } from "@/components/insights/types";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api";
import { formatDate, inputToMinor, money } from "@/lib/format";
import { requireSession } from "@/lib/session";

export const metadata = { title: "Search" };

type SearchParams = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function highlight(text: string, term: string): React.ReactNode {
  const trimmed = term.trim();
  if (!trimmed) return text;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, index) =>
    part.toLowerCase() === trimmed.toLowerCase() ? (
      <mark key={index} className="rounded bg-amber-soft px-0.5 text-ink">
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, entitlements } = await requireSession();
  const params = await searchParams;

  const filters: SearchFilters = {
    q: one(params.q) ?? "",
    groupId: one(params.groupId) ?? "",
    categoryId: one(params.categoryId) ?? "",
    friendId: one(params.friendId) ?? "",
    from: one(params.from) ?? "",
    to: one(params.to) ?? "",
    min: one(params.min) ?? "",
    max: one(params.max) ?? "",
    includeDeleted: one(params.includeDeleted) === "1",
  };
  const cursor = one(params.cursor);
  const hasFilters = Boolean(
    filters.q || filters.groupId || filters.categoryId || filters.friendId || filters.from || filters.to || filters.min || filters.max,
  );

  const [groupsResult, categoriesResult, friendsResult, savedResult] = await Promise.allSettled([
    apiFetch<GroupSummaryDTO[]>("/groups"),
    apiFetch<CategoryDTO[]>("/categories"),
    apiFetch<FriendsResponse>("/friends"),
    entitlements.limits.canUseSavedSearches
      ? apiFetch<{ items: SavedSearchDTO[] }>("/saved-searches")
      : Promise.resolve({ items: [] as SavedSearchDTO[] }),
  ]);

  if (friendsResult.status === "rejected") {
    const reason = friendsResult.reason;
    if (reason instanceof ApiRequestError && (reason.status === 401 || reason.code === "unauthorized")) redirect("/login");
  }

  const groups: GroupOption[] =
    groupsResult.status === "fulfilled"
      ? groupsResult.value.filter((group) => !group.archivedAt).map((group) => ({ id: group.id, name: group.name, emoji: group.emoji, currency: group.currency }))
      : [];
  const categories: CategoryOption[] =
    categoriesResult.status === "fulfilled"
      ? categoriesResult.value.map((category) => ({ id: category.id, name: category.name, icon: category.icon, color: category.color }))
      : [];
  const friends: FriendOption[] =
    friendsResult.status === "fulfilled" ? friendsResult.value.friends.map((friend) => ({ id: friend.user.id, name: friend.user.name })) : [];
  const savedSearches: SavedSearchDTO[] = savedResult.status === "fulfilled" ? savedResult.value.items : [];

  let results: ExpenseSummaryDTO[] = [];
  let nextCursor: string | null = null;
  let searchError: string | null = null;

  if (hasFilters) {
    const minMinor = filters.min ? inputToMinor(filters.min, user.defaultCurrency) : null;
    const maxMinor = filters.max ? inputToMinor(filters.max, user.defaultCurrency) : null;
    try {
      const page = await apiFetch<Page<ExpenseSummaryDTO>>("/search", {
        query: {
          q: filters.q.trim() || undefined,
          groupId: filters.groupId || undefined,
          categoryId: filters.categoryId || undefined,
          from: filters.from ? `${filters.from}T00:00:00.000Z` : undefined,
          to: filters.to ? `${filters.to}T23:59:59.999Z` : undefined,
          minAmountMinor: minMinor ?? undefined,
          maxAmountMinor: maxMinor ?? undefined,
          includeDeleted: filters.includeDeleted || undefined,
          cursor,
          limit: 25,
        },
      });
      results = page.items;
      nextCursor = page.nextCursor;
    } catch (error) {
      if (error instanceof ApiRequestError && (error.status === 401 || error.code === "unauthorized")) redirect("/login");
      searchError = errorMessage(error);
    }
  }

  const activeGroup = groups.find((group) => group.id === filters.groupId);
  const activeCategory = categories.find((category) => category.id === filters.categoryId);
  const activeFriend = friends.find((friend) => friend.id === filters.friendId);
  const summaryChips = [
    activeGroup ? `${activeGroup.emoji} ${activeGroup.name}` : null,
    activeCategory ? `${categoryGlyph(activeCategory.icon)} ${activeCategory.name}` : null,
    activeFriend ? activeFriend.name : null,
    filters.from ? `from ${filters.from}` : null,
    filters.to ? `to ${filters.to}` : null,
    filters.min ? `≥ ${filters.min} ${user.defaultCurrency}` : null,
    filters.max ? `≤ ${filters.max} ${user.defaultCurrency}` : null,
    filters.includeDeleted ? "including deleted" : null,
  ].filter((chip): chip is string => Boolean(chip));

  const loadMoreHref = (() => {
    if (!nextCursor) return null;
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (key === "includeDeleted") {
        if (value) next.set("includeDeleted", "1");
      } else if (typeof value === "string" && value) {
        next.set(key, value);
      }
    }
    next.set("cursor", nextCursor);
    return `/search?${next.toString()}`;
  })();

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Find it"
        title="Search"
        subtitle="Every expense, note and category you can see — with the filters in the URL so you can share the result."
      />

      <SearchControls
        initial={filters}
        groups={groups}
        categories={categories}
        friends={friends}
        savedSearches={savedSearches}
        canSaveSearches={entitlements.limits.canUseSavedSearches}
        canIncludeDeleted={user.plan === "pro"}
        currency={user.defaultCurrency}
      />

      {summaryChips.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {summaryChips.map((chip) => (
            <span key={chip} className="rounded-full bg-paper-deep px-2.5 py-1 text-[0.6875rem] text-ink-soft">
              {chip}
            </span>
          ))}
        </div>
      ) : null}

      {searchError ? (
        <EmptyState
          icon={<SearchIcon className="size-6" />}
          title="Search isn't available yet"
          description={`GET /api/search answered with: ${searchError}. The page is wired to the contract and fills in when the ledger endpoints land.`}
        />
      ) : !hasFilters ? (
        <EmptyState
          icon={<SearchIcon className="size-6" />}
          title="Search the whole ledger"
          description="Match a description or note, then narrow by group, category, member, date or amount. Press Filters to start."
        />
      ) : results.length === 0 ? (
        <div className="rounded-[var(--radius-card)] border border-dashed border-line-strong/80 bg-card/50 px-6 py-12 text-center">
          <p className="font-display text-2xl">No results</p>
          <p className="mx-auto mt-1 max-w-sm text-[0.8125rem] text-muted">
            Nothing matches {filters.q ? `“${filters.q}”` : "these filters"}. Try a shorter word, a wider date range, or clear the filters.
          </p>
          <Link href="/search" className="mt-4 inline-block text-[0.8125rem] font-medium text-green underline underline-offset-2">
            Clear everything
          </Link>
        </div>
      ) : (
        <>
          <div className="mb-2 flex items-baseline justify-between">
            <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">
              {results.length} {results.length === 1 ? "result" : "results"}
              {cursor ? " on this page" : ""}
            </p>
            {filters.q ? <p className="text-[0.6875rem] text-muted">matching “{filters.q}”</p> : null}
          </div>

          <Card className="divide-y divide-line overflow-hidden">
            {results.map((expense) => (
              <Link
                key={expense.id}
                href={`/expenses/${expense.id}`}
                className="flex items-start gap-3 p-3.5 transition-colors hover:bg-paper/60 focus-visible:bg-paper/60 focus-visible:outline-none sm:px-4"
              >
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-paper-deep text-[0.875rem]" aria-hidden="true">
                  {categoryGlyph(expense.category?.icon)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[0.875rem] font-medium">
                    {highlight(expense.description, filters.q)}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[0.6875rem] text-muted">
                    <span className="truncate">{highlight(expense.groupName ?? "No group", filters.q)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDate(expense.spentAt)}</span>
                    {expense.category ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{highlight(expense.category.name, filters.q)}</span>
                      </>
                    ) : null}
                    {expense.commentCount > 0 ? (
                      <span className="inline-flex items-center gap-0.5"><MessageSquare className="size-3" /> {expense.commentCount}</span>
                    ) : null}
                    {expense.attachmentCount > 0 ? (
                      <span className="inline-flex items-center gap-0.5"><Paperclip className="size-3" /> {expense.attachmentCount}</span>
                    ) : null}
                    {expense.deletedAt ? <Badge tone="coral">deleted</Badge> : null}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="numeric text-[0.875rem] font-medium">{money(expense.amountMinor, expense.currency)}</p>
                  <p className="text-[0.625rem] uppercase tracking-[0.08em] text-muted">
                    your share {money(expense.myShareMinor, expense.currency)}
                  </p>
                </div>
              </Link>
            ))}
          </Card>

          {loadMoreHref ? (
            <div className="mt-4 flex justify-center">
              <Link href={loadMoreHref} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 text-[0.8125rem] font-medium hover:bg-paper-deep">
                Load more <Sparkles className="size-3.5 text-amber" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
