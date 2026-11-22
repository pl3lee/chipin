"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SavedSearchDTO } from "@chipin/contracts";
import { Bookmark, ChevronDown, Link2, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ProGate, ProRequiredNote } from "@/components/insights/pro-gate";
import { categoryGlyph, type CategoryOption, type GroupOption } from "@/components/insights/types";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export interface SearchFilters {
  q: string;
  groupId: string;
  categoryId: string;
  friendId: string;
  from: string;
  to: string;
  min: string;
  max: string;
  includeDeleted: boolean;
}

export interface FriendOption {
  id: string;
  name: string;
}

export function SearchControls({
  initial,
  groups,
  categories,
  friends,
  savedSearches,
  canSaveSearches,
  canIncludeDeleted,
  currency,
}: {
  initial: SearchFilters;
  groups: GroupOption[];
  categories: CategoryOption[];
  friends: FriendOption[];
  savedSearches: SavedSearchDTO[];
  canSaveSearches: boolean;
  canIncludeDeleted: boolean;
  currency: string;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<SearchFilters>(initial);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saving, setSaving] = useState(false);
  const [proNotice, setProNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedSearchDTO[]>(savedSearches);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(draft);
  latest.current = draft;

  function urlFor(filters: SearchFilters): string {
    const params = new URLSearchParams();
    if (filters.q.trim()) params.set("q", filters.q.trim());
    if (filters.groupId) params.set("groupId", filters.groupId);
    if (filters.categoryId) params.set("categoryId", filters.categoryId);
    if (filters.friendId) params.set("friendId", filters.friendId);
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    if (filters.min) params.set("min", filters.min);
    if (filters.max) params.set("max", filters.max);
    if (filters.includeDeleted) params.set("includeDeleted", "1");
    const query = params.toString();
    return query ? `/search?${query}` : "/search";
  }

  function apply(next: SearchFilters, mode: "replace" | "push" = "replace") {
    setDraft(next);
    const url = urlFor(next);
    if (mode === "push") router.push(url, { scroll: false });
    else router.replace(url, { scroll: false });
  }

  function schedule(next: SearchFilters) {
    setDraft(next);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      router.replace(urlFor(latest.current), { scroll: false });
    }, 400);
  }

  useEffect(() => () => { if (debounce.current) clearTimeout(debounce.current); }, []);

  const activeCount = useMemo(
    () =>
      [draft.groupId, draft.categoryId, draft.friendId, draft.from, draft.to, draft.min, draft.max].filter(Boolean).length +
      (draft.includeDeleted ? 1 : 0),
    [draft],
  );

  const memberFilterNotice = draft.friendId
    ? `Member filtering is wired into the URL (friendId) but GET /api/search doesn't accept it yet — these results are not filtered by that person.`
    : null;

  async function saveSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setProNotice(null);
    try {
      const created = await apiClient<SavedSearchDTO>("/saved-searches", {
        method: "POST",
        body: {
          name: saveName.trim() || "Saved search",
          query: {
            q: draft.q.trim() || undefined,
            groupId: draft.groupId || undefined,
            categoryId: draft.categoryId || undefined,
            friendId: draft.friendId || undefined,
            from: draft.from || undefined,
            to: draft.to || undefined,
            min: draft.min || undefined,
            max: draft.max || undefined,
            includeDeleted: draft.includeDeleted || undefined,
          },
        },
      });
      setSaved((current) => [...current, created]);
      setSaveOpen(false);
      setSaveName("");
      toast.success("Search saved");
    } catch (error) {
      const detail = describeError(error);
      if (detail.unauthorized) return redirectToLogin();
      if (detail.proRequired) setProNotice(detail.message);
      else toast.error(detail.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteSaved(id: string) {
    try {
      await apiClient(`/saved-searches?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      setSaved((current) => current.filter((entry) => entry.id !== id));
      toast.success("Saved search removed");
    } catch (error) {
      const detail = describeError(error);
      if (detail.unauthorized) return redirectToLogin();
      toast.error(detail.message);
    }
  }

  return (
    <div className="mb-6 space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            aria-label="Search expenses"
            placeholder="Dinner in Lisbon, groceries, that Airbnb…"
            value={draft.q}
            onChange={(event) => schedule({ ...draft, q: event.target.value })}
            className="h-12 pl-10 pr-10 text-[0.9375rem]"
            autoFocus
          />
          {draft.q ? (
            <button
              type="button"
              onClick={() => apply({ ...draft, q: "" }, "push")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted hover:bg-paper-deep hover:text-ink"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={filtersOpen || activeCount > 0 ? "secondary" : "secondary"}
            onClick={() => setFiltersOpen((open) => !open)}
            aria-expanded={filtersOpen}
          >
            <SlidersHorizontal className="size-4" /> Filters
            {activeCount > 0 ? (
              <span className="ml-1 inline-flex size-5 items-center justify-center rounded-full bg-green text-[0.625rem] font-semibold text-white">{activeCount}</span>
            ) : null}
            <ChevronDown className={cn("size-3.5 transition-transform", filtersOpen && "rotate-180")} />
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(window.location.href);
                toast.success("Link copied — filters included");
              } catch {
                toast.error("Couldn't copy the link");
              }
            }}
            aria-label="Copy a shareable link to this search"
          >
            <Link2 className="size-4" />
          </Button>
        </div>
      </div>

      {filtersOpen ? (
        <Card className="animate-pop p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Group">
              <Select value={draft.groupId || "all"} onValueChange={(value) => apply({ ...draft, groupId: value === "all" ? "" : value })}>
                <SelectTrigger aria-label="Filter by group"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Every group</SelectItem>
                  {groups.map((group) => (
                    <SelectItem key={group.id} value={group.id}>{group.emoji} {group.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Category">
              <Select value={draft.categoryId || "all"} onValueChange={(value) => apply({ ...draft, categoryId: value === "all" ? "" : value })}>
                <SelectTrigger aria-label="Filter by category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Every category</SelectItem>
                  {categories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>{categoryGlyph(category.icon)} {category.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Member">
              <Select value={draft.friendId || "all"} onValueChange={(value) => apply({ ...draft, friendId: value === "all" ? "" : value })}>
                <SelectTrigger aria-label="Filter by member"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Anyone</SelectItem>
                  {friends.map((friend) => (
                    <SelectItem key={friend.id} value={friend.id}>{friend.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="From">
              <Input
                type="date"
                value={draft.from}
                max={draft.to || undefined}
                onChange={(event) => apply({ ...draft, from: event.target.value })}
                aria-label="Spent on or after"
              />
            </Field>
            <Field label="To">
              <Input
                type="date"
                value={draft.to}
                min={draft.from || undefined}
                onChange={(event) => apply({ ...draft, to: event.target.value })}
                aria-label="Spent on or before"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`Min (${currency})`}>
                <Input
                  inputMode="decimal"
                  value={draft.min}
                  onChange={(event) => schedule({ ...draft, min: event.target.value })}
                  placeholder="0"
                  className="numeric"
                  aria-label="Minimum amount"
                />
              </Field>
              <Field label={`Max (${currency})`}>
                <Input
                  inputMode="decimal"
                  value={draft.max}
                  onChange={(event) => schedule({ ...draft, max: event.target.value })}
                  placeholder="∞"
                  className="numeric"
                  aria-label="Maximum amount"
                />
              </Field>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <label htmlFor="include-deleted" className="flex items-center gap-2 text-[0.75rem] text-ink-soft">
              <Switch
                id="include-deleted"
                checked={draft.includeDeleted}
                onCheckedChange={(checked) => {
                  if (!canIncludeDeleted) {
                    setProNotice("Including deleted expenses is a Pro filter.");
                    return;
                  }
                  apply({ ...draft, includeDeleted: checked });
                }}
                aria-label="Include deleted expenses"
              />
              Include deleted
              {!canIncludeDeleted ? <span className="text-[0.625rem] uppercase tracking-[0.1em] text-amber">Pro</span> : null}
            </label>
            <button
              type="button"
              onClick={() => apply({ q: draft.q, groupId: "", categoryId: "", friendId: "", from: "", to: "", min: "", max: "", includeDeleted: false })}
              className="text-[0.75rem] font-medium text-muted underline underline-offset-2 hover:text-ink"
            >
              Clear filters
            </button>
          </div>

          {draft.includeDeleted ? (
            <p className="mt-2 text-[0.6875rem] text-muted">
              The filter is sent as <code className="numeric">includeDeleted</code>. The current search endpoint doesn't return
              soft-deleted expenses yet, so results may look unchanged.
            </p>
          ) : null}
          {memberFilterNotice ? <p className="mt-2 text-[0.6875rem] text-amber">{memberFilterNotice}</p> : null}
          {proNotice ? <div className="mt-3"><ProRequiredNote message={proNotice} /></div> : null}
        </Card>
      ) : null}

      <div className="rounded-2xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[0.6875rem] uppercase tracking-[0.14em] text-muted">
            <Bookmark className="size-3" /> Saved searches
          </p>
          {canSaveSearches ? (
            <Button size="sm" variant="ghost" onClick={() => setSaveOpen(true)}>
              Save this search
            </Button>
          ) : (
            <span className="text-[0.6875rem] text-amber">Pro</span>
          )}
        </div>

        {canSaveSearches ? (
          saved.length === 0 ? (
            <p className="mt-1 text-[0.75rem] text-muted">Nothing saved yet. Apply a few filters, then save them for one click.</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {saved.map((entry) => (
                <li key={entry.id} className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-card pl-2.5 pr-1 text-[0.75rem]">
                  <a href={`/search?${new URLSearchParams(Object.entries(entry.query).filter(([, value]) => typeof value === "string" || typeof value === "boolean").map(([key, value]) => [key, String(value)] as [string, string])).toString()}`} className="py-1 hover:underline">
                    {entry.name}
                  </a>
                  <button
                    type="button"
                    onClick={() => deleteSaved(entry.id)}
                    className="rounded-full p-1 text-muted hover:bg-coral-soft hover:text-coral"
                    aria-label={`Delete saved search ${entry.name}`}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          <ProGate
            compact
            className="mt-2 border-0 bg-transparent p-0 shadow-none"
            title="Save the searches you repeat"
            description="Pro keeps named filters — “Lisbon trip”, “Rent”, “Unsettled over 100” — one click away."
          />
        )}
      </div>

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Save this search</DialogTitle>
            <DialogDescription>The filters become a named shortcut in this bar. You can delete it any time.</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveSearch} className="space-y-3">
            <div>
              <Label htmlFor="saved-name">Name</Label>
              <Input id="saved-name" value={saveName} onChange={(event) => setSaveName(event.target.value)} placeholder="Lisbon trip" maxLength={60} autoFocus required />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSaveOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" loading={saving}>Save search</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="block text-[0.6875rem] uppercase tracking-[0.1em] text-muted">{label}</span>
      {children}
    </div>
  );
}
