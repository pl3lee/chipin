import { personAccessibleName } from "@chipin/core/person"

export function PersonName({
  person,
}: {
  person: { is_placeholder: boolean; name: string }
}) {
  if (!person.is_placeholder) {
    return <>{person.name}</>
  }

  return (
    <>
      <span aria-hidden="true">{person.name}</span>
      <span className="sr-only">{personAccessibleName(person)}</span>
    </>
  )
}
