const readDetail = (data: unknown): string | null => {
  if (typeof data === "string" && data !== "") {
    return data
  }
  if (typeof data !== "object" || data === null) {
    return null
  }
  const record = data as { detail?: unknown }
  return typeof record.detail === "string" && record.detail !== ""
    ? record.detail
    : null
}

export class ApiError<TData = unknown> extends Error {
  readonly data: TData
  readonly headers: Headers
  readonly status: number

  constructor({
    data,
    headers,
    status,
    statusText,
  }: {
    data: TData
    headers: Headers
    status: number
    statusText: string
  }) {
    super(
      readDetail(data) ??
        (statusText !== ""
          ? statusText
          : `Request failed with status ${status}.`)
    )
    this.name = "ApiError"
    this.data = data
    this.headers = headers
    this.status = status
  }
}
