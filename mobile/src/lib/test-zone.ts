const originalZone = process.env.TZ

export const restoreZone = (): void => {
  if (originalZone === undefined) {
    delete process.env.TZ
    return
  }
  process.env.TZ = originalZone
}

export const inZone = (zone: string, assertions: () => void): void => {
  process.env.TZ = zone
  try {
    assertions()
  } finally {
    restoreZone()
  }
}
