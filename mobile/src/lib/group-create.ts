import type {
  DefaultWeightBody,
  MemberRequestBody,
} from "../generated/api/model"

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
  members: readonly { id: string; name: string }[],
  drafts: readonly DraftMember[],
  meId: string,
  weights: ReadonlyMap<string, number>
): DefaultWeightBody[] => {
  const byPersonId = new Map<string, DraftMember>()
  const byName = new Map<string, DraftMember[]>()
  for (const draft of drafts) {
    if (draft.type === "person") {
      byPersonId.set(draft.personId, draft)
    }
    if (draft.type === "new") {
      const key = normalizeName(draft.name)
      byName.set(key, [...(byName.get(key) ?? []), draft])
    }
  }
  const meDraft = drafts.find((draft) => draft.type === "me")

  return members.map((member) => {
    const direct = byPersonId.get(member.id)
    if (direct) {
      return { person_id: member.id, weight: weights.get(direct.key) ?? 1 }
    }

    const queue = byName.get(normalizeName(member.name))
    const matched = queue?.shift()
    if (matched) {
      return { person_id: member.id, weight: weights.get(matched.key) ?? 1 }
    }

    if (meDraft && member.id === meId) {
      return { person_id: member.id, weight: weights.get(meDraft.key) ?? 1 }
    }

    return { person_id: member.id, weight: 1 }
  })
}
