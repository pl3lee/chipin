export const isNewEmailStartResult = <T extends object>(
  result: T | undefined,
  handled: T | undefined
) => Boolean(result && result !== handled)
