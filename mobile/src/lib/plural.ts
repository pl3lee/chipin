const formatCount = (count: number) =>
  Number.isInteger(count) ? String(count) : String(Number(count.toFixed(4)))

export const pluralize = (
  count: number,
  singular: string,
  plural = `${singular}s`
) => `${formatCount(count)} ${count === 1 ? singular : plural}`
