import type { ImportColumnMapping } from "@chipin/core/import-copy"
import { ApiError } from "~/lib/orval-fetch"

import type { ImportPreview } from "./import-export"

const parseBody = async (response: Response) => {
  const text = await response.text()
  if (!text) {
    return {}
  }

  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

const postForm = async <T>(path: string, form: FormData): Promise<T> => {
  const response = await fetch(path, {
    body: form,
    credentials: "include",
    method: "POST",
  })
  const data = await parseBody(response)

  if (!response.ok) {
    throw new ApiError({
      data,
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    })
  }

  return data as T
}

export const previewImport = async (
  groupId: string,
  file: File
): Promise<ImportPreview> => {
  const form = new FormData()
  form.append("file", file)

  return postForm<ImportPreview>(
    `/v1/groups/${encodeURIComponent(groupId)}/import/preview`,
    form
  )
}

export const importCsv = async (
  groupId: string,
  file: File,
  mapping: readonly ImportColumnMapping[]
): Promise<number> => {
  const form = new FormData()
  form.append("file", file)
  form.append("mapping", JSON.stringify(mapping))

  const body = await postForm<{ imported_count: number }>(
    `/v1/groups/${encodeURIComponent(groupId)}/import`,
    form
  )

  return body.imported_count
}
