import type {
  GroupBalancesResponseBody,
  GroupBody,
  GroupMemberBody,
} from "@chipin/core/generated/model"
import {
  canRemoveMember,
  memberBalanceParts,
} from "@chipin/core/member-balance"
import { displayName, PLACEHOLDER_STATUS_LABEL } from "@chipin/core/person"
import type { SectionState } from "@chipin/core/section-error"
import { useQueryClient } from "@tanstack/react-query"
import {
  LogOut,
  MoreHorizontal,
  Plus,
  TriangleAlert,
  UserMinus,
} from "lucide-react"
import { useState } from "react"
import { useNavigate } from "react-router"
import { toast } from "sonner"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { SectionError } from "~/components/section-error"
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "~/components/ui/field"
import { Input } from "~/components/ui/input"
import {
  BlockPersonDialog,
  useUnblockPerson,
} from "~/features/people/block-person-dialog"
import { ReportDialog } from "~/features/people/report-dialog"
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1GroupsByGroupIdMembersByPersonId,
  useGetV1Blocks,
  usePostV1GroupsByGroupIdMembers,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { pluralize } from "~/lib/plural"
import { PersonSearch } from "./person-search"

export type GroupMembersCardProps = {
  balances: SectionState<GroupBalancesResponseBody>
  group: GroupBody
  meId: string
}

export function GroupMembersCard({
  balances,
  group,
  meId,
}: GroupMembersCardProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const addMember = usePostV1GroupsByGroupIdMembers()
  const removeMember = useDeleteV1GroupsByGroupIdMembersByPersonId()
  const blocksQuery = useGetV1Blocks()
  const unblockPerson = useUnblockPerson()
  const members = group.members ?? []
  const me = members.find((member) => member.id === meId)
  const balancesData = balances.state === "ready" ? balances.data : null
  const myBalances = balancesData?.members?.find(
    (entry) => entry.person.id === meId
  )?.balances

  const [removing, setRemoving] = useState<GroupMemberBody | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [leavingOpen, setLeavingOpen] = useState(false)
  const [leaveError, setLeaveError] = useState<string | null>(null)
  const [addError, setAddError] = useState<string | null>(null)
  const [newPerson, setNewPerson] = useState<{
    email: string
    name: string
  } | null>(null)
  const [searchKey, setSearchKey] = useState(0)
  const [moderationTarget, setModerationTarget] = useState<{
    id: string
    name: string
    mode: "report" | "block"
  } | null>(null)

  const invalidate = () => queryClient.invalidateQueries()

  const add = async (
    input: { person_id: string } | { name: string; email?: string }
  ) => {
    setAddError(null)
    try {
      const response = await addMember.mutateAsync({
        data: input,
        groupId: group.id,
      })
      if (response.status !== 200) {
        throw new Error("The member could not be added.")
      }

      await invalidate()
      setNewPerson(null)
      setSearchKey((value) => value + 1)
      toast.success(`${response.data.name} added to the group.`)
    } catch (error) {
      setAddError(errorMessage(error))
    }
  }

  const remove = async (member: GroupMemberBody) => {
    setRemoveError(null)
    try {
      await removeMember.mutateAsync({
        groupId: group.id,
        personId: member.id,
      })
      await invalidate()
      setRemoving(null)
      toast.success(`${member.name} removed from the group.`)
    } catch (error) {
      setRemoveError(errorMessage(error))
    }
  }

  const leave = async () => {
    if (!me) {
      return
    }

    setLeaveError(null)
    try {
      await removeMember.mutateAsync({ groupId: group.id, personId: me.id })
      await invalidate()
      toast.success(`You left ${group.name}.`)
      navigate("/app/groups")
    } catch (error) {
      setLeaveError(errorMessage(error))
    }
  }

  return (
    <Card className="gap-4 py-5">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Members</CardTitle>
          <span className="text-muted-foreground text-xs">
            {pluralize(members.length, "person", "people")}
          </span>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        {balances.state === "failed" ? (
          <SectionError
            onRetry={balances.retry}
            retrying={balances.retrying}
            section="balances"
          />
        ) : null}
        <ul className="divide-y divide-border/70">
          {members.map((member) => {
            const isMe = member.id === meId
            const memberEntry = balancesData?.members?.find(
              (entry) => entry.person.id === member.id
            )
            const memberBalances = memberEntry?.balances
            const canRemove = canRemoveMember(memberBalances)

            return (
              <li
                className="flex flex-wrap items-center gap-3 py-2.5"
                key={member.id}
              >
                <PersonAvatar
                  id={member.id}
                  isPlaceholder={member.is_placeholder}
                  name={member.name}
                />
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium text-sm">
                    {displayName(member, meId)}
                  </p>
                  <p className="break-words text-muted-foreground text-xs">
                    {member.email
                      ? member.email +
                        (member.is_placeholder ? " · placeholder" : "")
                      : PLACEHOLDER_STATUS_LABEL}
                  </p>
                  {balancesData ? (
                    <p className="mt-0.5 text-muted-foreground text-xs">
                      {memberBalanceParts(member, memberBalances, meId).map(
                        (part) =>
                          part.type === "money" ? (
                            <Money
                              amountMinor={part.amountMinor}
                              currency={part.currency}
                              key={part.currency}
                              tone={part.tone}
                            />
                          ) : (
                            part.value
                          )
                      )}
                    </p>
                  ) : null}
                </div>
                {!isMe ? (
                  <>
                    {!member.is_placeholder && !member.is_deleted ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              aria-label={`Actions for ${displayName(member, meId)}`}
                              size="icon-sm"
                              variant="ghost"
                            />
                          }
                        >
                          <MoreHorizontal />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() =>
                              setModerationTarget({
                                id: member.id,
                                name: displayName(member, meId),
                                mode: "report",
                              })
                            }
                          >
                            Report {displayName(member, meId)}
                          </DropdownMenuItem>
                          {(
                            successData(blocksQuery.data?.data)?.blocked ?? []
                          ).some((person) => person.id === member.id) ? (
                            <DropdownMenuItem
                              onClick={() =>
                                void unblockPerson(
                                  member.id,
                                  displayName(member, meId)
                                )
                              }
                            >
                              Unblock {displayName(member, meId)}
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onClick={() =>
                                setModerationTarget({
                                  id: member.id,
                                  name: displayName(member, meId),
                                  mode: "block",
                                })
                              }
                            >
                              Block {displayName(member, meId)}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                    <Button
                      disabled={!canRemove}
                      aria-label={`Remove ${displayName(member, meId)}`}
                      onClick={() => {
                        setRemoveError(null)
                        setRemoving(member)
                      }}
                      size="sm"
                      variant="ghost"
                    >
                      <UserMinus />
                      Remove
                    </Button>
                  </>
                ) : null}
              </li>
            )
          })}
        </ul>

        <div>
          <p className="text-muted-foreground text-xs">Add a member</p>
          <div className="mt-1.5">
            <PersonSearch
              excludeIds={members.map((member) => member.id)}
              key={searchKey}
              onCreate={(name) => {
                setNewPerson({ email: "", name })
                setAddError(null)
              }}
              onSelect={(person) => {
                void add({ person_id: person.id })
              }}
              placeholder="Search people or add by name"
            />
          </div>

          {newPerson ? (
            <form
              className="mt-3 grid gap-3 rounded-lg bg-muted/40 p-3"
              onSubmit={(event) => {
                event.preventDefault()
                if (newPerson.name.trim().length === 0) {
                  return
                }
                void add({
                  name: newPerson.name.trim(),
                  ...(newPerson.email.trim()
                    ? { email: newPerson.email.trim() }
                    : {}),
                })
              }}
            >
              <FieldGroup className="gap-3">
                <Field>
                  <FieldLabel htmlFor="new-member-name">Name</FieldLabel>
                  <Input
                    id="new-member-name"
                    onChange={(event) =>
                      setNewPerson((current) =>
                        current
                          ? { ...current, name: event.target.value }
                          : current
                      )
                    }
                    value={newPerson.name}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="new-member-email">
                    Email (optional)
                  </FieldLabel>
                  <Input
                    id="new-member-email"
                    onChange={(event) =>
                      setNewPerson((current) =>
                        current
                          ? { ...current, email: event.target.value }
                          : current
                      )
                    }
                    placeholder="them@example.com"
                    type="email"
                    value={newPerson.email}
                  />
                  <FieldDescription>
                    A matching Google sign-in claims this placeholder later.
                  </FieldDescription>
                </Field>
              </FieldGroup>
              <div className="flex items-center gap-2">
                <Button disabled={addMember.isPending} size="sm" type="submit">
                  <Plus />
                  {addMember.isPending ? "Adding..." : "Add placeholder"}
                </Button>
                <Button
                  onClick={() => setNewPerson(null)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}

          {addError ? (
            <Alert className="mt-3" variant="destructive">
              <AlertDescription>{addError}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-border border-t pt-4">
          <div>
            <p className="font-medium text-sm">Leave this group</p>
            <p className="text-muted-foreground text-xs">
              Your expenses stay with the group.{" "}
              {canRemoveMember(myBalances)
                ? "You can leave at any time."
                : "Leave once your balance is settled."}
            </p>
          </div>
          <Button
            disabled={!canRemoveMember(myBalances)}
            onClick={() => {
              setLeaveError(null)
              setLeavingOpen(true)
            }}
            variant="outline"
          >
            <LogOut />
            Leave group
          </Button>
        </div>
      </CardContent>
      {moderationTarget?.mode === "report" ? (
        <ReportDialog
          kind="person"
          onOpenChange={(open) => {
            if (!open) setModerationTarget(null)
          }}
          open
          reportedName={moderationTarget.name}
          targetId={moderationTarget.id}
          title={`Report ${moderationTarget.name}`}
        />
      ) : null}
      {moderationTarget?.mode === "block" ? (
        <BlockPersonDialog
          name={moderationTarget.name}
          onOpenChange={(open) => {
            if (!open) setModerationTarget(null)
          }}
          open
          personId={moderationTarget.id}
        />
      ) : null}

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null)
            setRemoveError(null)
          }
        }}
        open={removing !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove {removing?.name ?? "this member"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They lose access to this group's expenses. Their past expenses
              stay on the ledger.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeError ? (
            <div className="px-6">
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>Member not removed</AlertTitle>
                <AlertDescription>{removeError}</AlertDescription>
              </Alert>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removeMember.isPending}
              onClick={() => {
                if (removing) {
                  void remove(removing)
                }
              }}
            >
              {removeMember.isPending ? "Removing..." : "Remove member"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog onOpenChange={setLeavingOpen} open={leavingOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave {group.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              You lose access to its expenses and balances. You can rejoin with
              an invite link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {leaveError ? (
            <div className="px-6">
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>Could not leave the group</AlertTitle>
                <AlertDescription>{leaveError}</AlertDescription>
              </Alert>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removeMember.isPending}
              onClick={() => {
                void leave()
              }}
            >
              {removeMember.isPending ? "Leaving..." : "Leave group"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
