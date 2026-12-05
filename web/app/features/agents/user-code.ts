export const USER_CODE_LENGTH = 8

const DASH_AFTER = 4

const CODE_PATTERN = `^[A-Z0-9]{${DASH_AFTER}}-[A-Z0-9]{${
  USER_CODE_LENGTH - DASH_AFTER
}}$`

export const USER_CODE_PLACEHOLDER = `${"X".repeat(DASH_AFTER)}-${"X".repeat(
  USER_CODE_LENGTH - DASH_AFTER
)}`

const isCodeCharacter = (character: string) => /[A-Z0-9]/.test(character)

// formatUserCode turns whatever the person typed or pasted into the XXXX-XXXX
// shape the device page shows: capitals, one dash after the fourth character,
// and nothing else.
export const formatUserCode = (value: string): string => {
  const kept = [...value.toUpperCase()]
    .filter(isCodeCharacter)
    .slice(0, USER_CODE_LENGTH)
    .join("")
  const head = kept.slice(0, DASH_AFTER)
  const tail = kept.slice(DASH_AFTER)

  return tail.length > 0 ? `${head}-${tail}` : head
}

export const isCompleteUserCode = (value: string) =>
  new RegExp(CODE_PATTERN).test(value)
