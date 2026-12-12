import type {
  DefaultWeightBody,
  MemberRequestBody,
} from "@chipin/core/generated/model"

export type DraftMember =
  | { key: string; type: "me" }
  | {
      isPlaceholder: boolean
      key: string
      name: string
      personId: string
      type: "person"
    }
  | { email: string; key: string; name: string; type: "new" }

const normalizeName = (name: string) => name.trim().toLowerCase()

export const memberPayload = (
  drafts: readonly DraftMember[]
): MemberRequestBody[] =>
  drafts.flatMap((draft): MemberRequestBody[] => {
    if (draft.type === "person") {
      return [{ person_id: draft.personId }]
    }
    if (draft.type === "new") {
      const email = draft.email.trim()
      return [{ name: draft.name.trim(), ...(email ? { email } : {}) }]
    }
    return []
  })

export const createWeightPayload = (
  members: readonly { email?: string | null; id: string; name: string }[],
  drafts: readonly DraftMember[],
  meId: string,
  weights: ReadonlyMap<string, number>
): DefaultWeightBody[] => {
  const byPersonId = new Map<string, DraftMember>()
  const byEmail = new Map<string, DraftMember>()
  const byName = new Map<string, DraftMember[]>()
  for (const draft of drafts) {
    if (draft.type === "person") {
      byPersonId.set(draft.personId, draft)
    }
    if (draft.type === "new") {
      const email = normalizeEmail(draft.email)
      if (email) {
        byEmail.set(email, draft)
      }
      const key = normalizeName(draft.name)
      byName.set(key, [...(byName.get(key) ?? []), draft])
    }
  }
  const meDraft = drafts.find((draft) => draft.type === "me")
  const used = new Set<string>()
  const weightFor = (personId: string, draft: DraftMember) => {
    used.add(draft.key)
    return { person_id: personId, weight: weights.get(draft.key) ?? 1 }
  }

  return members.map((member) => {
    const direct = byPersonId.get(member.id)
    if (direct) {
      return weightFor(member.id, direct)
    }

    if (meDraft && member.id === meId) {
      return weightFor(member.id, meDraft)
    }

    const byMemberEmail = byEmail.get(normalizeEmail(member.email ?? ""))
    if (byMemberEmail && !used.has(byMemberEmail.key)) {
      return weightFor(member.id, byMemberEmail)
    }

    const matched = byName
      .get(normalizeName(member.name))
      ?.find((draft) => !used.has(draft.key))
    if (matched) {
      return weightFor(member.id, matched)
    }

    return { person_id: member.id, weight: 1 }
  })
}

const normalizeEmail = (email: string) => email.trim().toLowerCase()
