import type { Person } from "@chipin/core/generated/model"
import {
  INVITE_CLAIM_INFO_TITLE,
  INVITE_CLAIM_TITLE,
  INVITE_MATCH_BADGE,
  INVITE_NEW_PERSON_LABEL,
  INVITE_PLACEHOLDER_DESCRIPTION,
  inviteChoice,
  inviteClaimBody,
  inviteClaimInfoBody,
  inviteJoinedMessage,
  inviteJoinLabel,
  inviteNewPersonDescription,
  NEW_INVITE_MEMBER,
} from "@chipin/core/group-invite"
import { useQueryClient } from "@tanstack/react-query"
import { Info, TriangleAlert, UserPlus } from "lucide-react"
import { useCallback, useState } from "react"
import { Link, useNavigate } from "react-router"
import { toast } from "sonner"
import { BrandLogo } from "~/components/brand-mark"
import { EmptyState } from "~/components/empty-state"
import { OpenInAppCard } from "~/components/open-in-app-card"
import { PersonAvatar } from "~/components/person-avatar"
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardFooter } from "~/components/ui/card"
import { Skeleton } from "~/components/ui/skeleton"
import { errorMessage } from "~/features/shell/error-message"
import {
  useGetV1Groups,
  useGetV1InvitesByToken,
  usePostV1InvitesByTokenAccept,
} from "~/generated/api/client"
import { detectAppPlatform } from "~/lib/open-in-app"
import { pluralize } from "~/lib/plural"
import { cn } from "~/lib/utils"

import { GroupKindIcon } from "./group-kind-icon"

export type JoinGroupProps = {
  signedInAs: string | null
  signedInName: string | null
  token: string
}

export function JoinGroup({ signedInAs, signedInName, token }: JoinGroupProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const inviteQuery = useGetV1InvitesByToken(token, {
    query: { enabled: token.length > 0, retry: false },
  })
  const groupsQuery = useGetV1Groups(
    { include_archived: true },
    { query: { refetchOnMount: "always" } }
  )
  const accept = usePostV1InvitesByTokenAccept()
  const [selection, setSelection] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [joined, setJoined] = useState<{
    groupId: string
    message: string
    openLabel: string
    hasAppHandoff: boolean
  } | null>(null)

  const joinedHeadingRef = useCallback(
    (node: HTMLHeadingElement | null) => {
      if (!node || !joined) return

      node.focus()
      let active = true
      void queryClient.invalidateQueries().then(() => {
        if (active && !joined.hasAppHandoff) {
          toast.success(joined.message)
          void navigate(`/app/groups/${joined.groupId}`)
        }
      })
      return () => {
        active = false
      }
    },
    [joined, navigate, queryClient]
  )

  const invite = inviteQuery.data?.status === 200 ? inviteQuery.data.data : null
  const group = invite?.group ?? null
  const claimable = invite?.claimable ?? []
  const { choice, matchedPersonId } = inviteChoice(
    claimable,
    selection,
    signedInName
  )
  const selectedPerson = choice.kind === "claim" ? choice.person : null
  const myGroups =
    groupsQuery.data?.status === 200 ? (groupsQuery.data.data.groups ?? []) : []
  const alreadyMember = group
    ? myGroups.some((entry) => entry.id === group.id)
    : false
  const claimLayout = claimable.length > 0 && !alreadyMember

  const join = async () => {
    if (
      choice.kind === "pending" ||
      accept.isPending ||
      alreadyMember ||
      joined
    ) {
      return
    }
    setError(null)
    try {
      const response = await accept.mutateAsync({
        data:
          choice.kind === "claim" ? { claim_person_id: choice.person.id } : {},
        token,
      })
      if (response.status !== 200) {
        throw new Error("Could not join this group.")
      }

      const hasAppHandoff = Boolean(
        detectAppPlatform(navigator.userAgent, navigator.maxTouchPoints)
      )
      setJoined({
        groupId: response.data.id,
        hasAppHandoff,
        message: inviteJoinedMessage(
          response.data.name,
          choice.kind === "claim" ? choice.person.name : null
        ),
        openLabel: hasAppHandoff
          ? `Open ${response.data.name} in browser`
          : `Open ${response.data.name}`,
      })
    } catch (joinError) {
      setError(errorMessage(joinError, "Could not join this group."))
    }
  }

  if (joined) {
    return (
      <main className="min-h-svh bg-background">
        <div className="mx-auto flex min-h-svh w-full max-w-lg flex-col justify-center px-4 py-10 sm:py-12">
          <BrandLogo className="mb-8" />
          <h1
            className="font-heading font-semibold text-3xl tracking-tight"
            ref={joinedHeadingRef}
            tabIndex={-1}
          >
            {joined.message}
          </h1>
          <Button
            className="mt-5 h-auto min-h-11 w-full whitespace-normal py-2 text-center"
            nativeButton={false}
            render={<Link to={`/app/groups/${joined.groupId}`} />}
          >
            {joined.openLabel}
          </Button>
          <OpenInAppCard className="mt-5" token={token} />
        </div>
      </main>
    )
  }

  if (
    inviteQuery.isLoading ||
    groupsQuery.isLoading ||
    (groupsQuery.isFetching && !groupsQuery.isFetchedAfterMount)
  ) {
    return (
      <main className="min-h-svh bg-background">
        <div className="mx-auto flex min-h-svh w-full max-w-lg flex-col justify-center px-4 py-12">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="mt-10 h-3 w-24" />
          <Skeleton className="mt-2 h-9 w-64" />
          <div className="mt-6 rounded-[10px] border border-border bg-card p-6">
            <Skeleton className="h-11 w-11 rounded-[11px]" />
            <Skeleton className="mt-4 h-6 w-48" />
            <Skeleton className="mt-2 h-4 w-32" />
            <Skeleton className="mt-6 h-10 w-full" />
          </div>
        </div>
      </main>
    )
  }

  if (!group) {
    return (
      <main className="min-h-svh bg-background">
        <div className="mx-auto flex min-h-svh w-full max-w-lg flex-col justify-center px-4 py-12">
          <BrandLogo className="mb-8" />

          <EmptyState
            action={
              <Button
                nativeButton={false}
                render={<Link to="/app/groups" />}
                variant="outline"
              >
                Go to your groups
              </Button>
            }
            description="The link may have been rotated, or the group was deleted. Ask for a fresh invite link."
            title="This invite link is not valid"
          />
        </div>
      </main>
    )
  }

  const claimablePerson = (person: Person) => (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-3 border-border border-b p-3 transition-colors",
        selectedPerson?.id === person.id ? "bg-primary/5" : "hover:bg-muted/50"
      )}
      key={person.id}
    >
      <input
        checked={selectedPerson?.id === person.id}
        className="size-4 accent-[var(--primary)]"
        name="claim-person"
        onChange={() => setSelection(person.id)}
        type="radio"
        value={person.id}
      />
      <PersonAvatar id={person.id} isPlaceholder name={person.name} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium text-sm">{person.name}</span>
          {matchedPersonId === person.id ? (
            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-[11px] text-primary">
              {INVITE_MATCH_BADGE}
            </span>
          ) : null}
        </span>
        <span className="block truncate text-muted-foreground text-xs">
          {person.email ?? INVITE_PLACEHOLDER_DESCRIPTION}
        </span>
      </span>
    </label>
  )

  const joinAction = (
    <>
      {error ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Could not join</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button
        className="w-full"
        disabled={accept.isPending || choice.kind === "pending"}
        onClick={() => {
          void join()
        }}
      >
        {accept.isPending ? "Joining..." : inviteJoinLabel(choice, group.name)}
      </Button>
    </>
  )

  return (
    <main className="min-h-svh bg-background">
      <div className="mx-auto flex min-h-svh w-full max-w-lg flex-col justify-center px-4 py-10 sm:py-12">
        <BrandLogo className="mb-8" />

        {claimLayout ? (
          <>
            <div>
              <h1 className="font-heading font-semibold text-3xl tracking-tight">
                {INVITE_CLAIM_TITLE}
              </h1>
              <p className="mt-2 text-muted-foreground text-sm">
                {inviteClaimBody(group.name)}
              </p>
            </div>
            <div className="mt-5 flex items-center gap-3 rounded-[10px] border border-border bg-card p-3">
              <GroupKindIcon kind={group.kind} size="lg" />
              <div className="min-w-0">
                <p className="truncate font-medium text-sm">{group.name}</p>
                <p className="text-muted-foreground text-sm">
                  {pluralize(group.member_count, "person", "people")}
                </p>
              </div>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3">
            <GroupKindIcon kind={group.kind} size="lg" />
            <div className="min-w-0">
              <h1 className="truncate font-heading font-semibold text-3xl tracking-tight">
                {alreadyMember ? group.name : `Join ${group.name}`}
              </h1>
              <p className="text-muted-foreground text-sm">
                {pluralize(group.member_count, "person", "people")}
              </p>
            </div>
          </div>
        )}

        {claimLayout ? (
          <div className="mt-5 grid gap-4">
            <fieldset>
              <legend className="sr-only">Are you one of these people?</legend>
              <div className="overflow-hidden rounded-[10px] border border-border">
                {claimable.map(claimablePerson)}
                <label
                  className={cn(
                    "flex cursor-pointer items-center gap-3 p-3 transition-colors",
                    choice.kind === "new" ? "bg-primary/5" : "hover:bg-muted/50"
                  )}
                >
                  <input
                    checked={choice.kind === "new"}
                    className="size-4 accent-[var(--primary)]"
                    name="claim-person"
                    onChange={() => setSelection(NEW_INVITE_MEMBER)}
                    type="radio"
                    value={NEW_INVITE_MEMBER}
                  />
                  <span className="flex size-6 items-center justify-center rounded-full border border-border border-dashed text-muted-foreground">
                    <UserPlus className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-sm">
                      {INVITE_NEW_PERSON_LABEL}
                    </span>
                    <span className="block text-muted-foreground text-xs">
                      {
                        inviteNewPersonDescription(
                          signedInAs ?? "yourself"
                        ).split(": ")[0]
                      }
                    </span>
                    <span className="block break-all font-mono text-muted-foreground text-xs">
                      {signedInAs ?? "yourself"}
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>
            {selectedPerson ? (
              <div className="flex gap-3 rounded-lg border border-primary/25 bg-primary/5 p-3">
                <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                <div>
                  <p className="font-medium text-sm">
                    {INVITE_CLAIM_INFO_TITLE}
                  </p>
                  <p className="mt-1 text-muted-foreground text-sm">
                    {inviteClaimInfoBody(selectedPerson.name)} That includes
                    what they owe and what others owe them.
                  </p>
                </div>
              </div>
            ) : null}
            {joinAction}
          </div>
        ) : (
          <Card className="mt-5">
            <CardContent className="grid gap-4">
              {alreadyMember ? (
                <p className="text-muted-foreground text-sm">
                  You are already a member. You do not need to accept this
                  invite again.
                </p>
              ) : (
                <p className="text-muted-foreground text-sm">
                  You will join as {signedInAs ?? "yourself"}.
                </p>
              )}

              {alreadyMember ? null : joinAction}
            </CardContent>

            {alreadyMember ? (
              <CardFooter className="border-border border-t">
                <Button
                  className="w-full"
                  nativeButton={false}
                  render={<Link to={`/app/groups/${group.id}`} />}
                >
                  Open {group.name}
                </Button>
              </CardFooter>
            ) : null}
          </Card>
        )}

        <OpenInAppCard className="mt-5" token={token} />

        <div className="mt-5 flex flex-col items-center gap-1 text-center text-muted-foreground text-xs">
          {alreadyMember ? (
            <p>Signed in as {signedInAs ?? "your ChipIn account"}</p>
          ) : null}
          <Link
            className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
            to="/app"
          >
            Go to ChipIn
          </Link>
        </div>
      </div>
    </main>
  )
}
