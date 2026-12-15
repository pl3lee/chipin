import { todayISO } from "@chipin/core/date"
import type {
  ImportPreviewBody,
  ImportResponseBody,
} from "@chipin/core/generated/model"
import type { ImportColumnMapping } from "@chipin/core/import-copy"
import * as DocumentPicker from "expo-document-picker"
import { File, Paths, UploadType } from "expo-file-system"
import * as Sharing from "expo-sharing"
import { ApiError } from "@/api/api-error"
import {
  getGetV1ExportExpensesCsvUrl,
  getPostV1GroupsByGroupIdImportPreviewUrl,
  getPostV1GroupsByGroupIdImportUrl,
} from "@/generated/api/client"

import { csvFileName } from "@/lib/settings-import"
import { getSessionOrigin, getSessionToken } from "@/session/store"

export type PickedCsv = {
  mimeType: string
  name: string
  uri: string
}

export type CsvExport = {
  fileName: string
  text: string
}

const parseBody = (body: string): unknown => {
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

const noServerError = () =>
  new ApiError({
    data: null,
    headers: new Headers(),
    status: 0,
    statusText: "No server selected. Connect to your server first.",
  })

const serverUrl = (path: string): string => {
  const origin = getSessionOrigin()
  if (!origin) {
    throw noServerError()
  }
  return new URL(path, origin).toString()
}

const authHeaders = (accept: string): Record<string, string> => {
  const token = getSessionToken()
  return token
    ? { Accept: accept, Authorization: `Bearer ${token}` }
    : { Accept: accept }
}

// expo-file-system uploads the picked CSV natively; the generated multipart
// helper only types web Blobs.
const uploadCsv = async (
  path: string,
  file: PickedCsv,
  parameters?: Record<string, string>
): Promise<string> => {
  const result = await new File(file.uri).upload(serverUrl(path), {
    fieldName: "file",
    headers: authHeaders("application/json"),
    httpMethod: "POST",
    mimeType: file.mimeType,
    parameters,
    // On iOS, expo-file-system 58 creates its default background session off the
    // main thread, which stops the app.
    sessionType: "foreground",
    uploadType: UploadType.MULTIPART,
  })

  if (result.status < 200 || result.status >= 300) {
    throw new ApiError({
      data: parseBody(result.body),
      headers: new Headers(result.headers),
      status: result.status,
      statusText: "",
    })
  }

  return result.body
}

// Android's document provider reports .csv files as "text/comma-separated-values",
// so the picker has to accept every MIME type a CSV can arrive as.
const CSV_MIME_TYPES = [
  "text/csv",
  "text/comma-separated-values",
  "application/csv",
  "text/plain",
]

export const pickSplitwiseCsv = async (): Promise<PickedCsv | null> => {
  const result = await DocumentPicker.getDocumentAsync({
    copyToCacheDirectory: false,
    multiple: false,
    type: CSV_MIME_TYPES,
  })
  if (result.canceled) {
    return null
  }

  const asset = result.assets[0]
  if (!asset) {
    return null
  }

  return {
    mimeType: asset.mimeType ?? "text/csv",
    name: asset.name,
    uri: asset.uri,
  }
}

export const previewSplitwiseCsv = async (
  groupId: string,
  file: PickedCsv
): Promise<ImportPreviewBody> => {
  const body = await uploadCsv(
    getPostV1GroupsByGroupIdImportPreviewUrl(groupId),
    file
  )

  return JSON.parse(body) as ImportPreviewBody
}

export const importSplitwiseCsv = async (
  groupId: string,
  file: PickedCsv,
  mapping: readonly ImportColumnMapping[]
): Promise<number> => {
  const body = await uploadCsv(
    getPostV1GroupsByGroupIdImportUrl(groupId),
    file,
    {
      mapping: JSON.stringify(mapping),
    }
  )
  const parsed = JSON.parse(body) as ImportResponseBody

  return parsed.imported_count
}

export const exportExpensesCsv = async (
  groupId: string
): Promise<CsvExport> => {
  const path = getGetV1ExportExpensesCsvUrl(
    groupId === "" ? undefined : { group_id: groupId }
  )
  const response = await fetch(serverUrl(path), {
    headers: authHeaders("text/csv"),
  })

  if (!response.ok) {
    throw new ApiError({
      data: await response.text(),
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    })
  }

  return {
    fileName: csvFileName(
      response.headers.get("Content-Disposition"),
      `chipin-export-${todayISO()}.csv`
    ),
    text: await response.text(),
  }
}

export const shareCsv = async (name: string, text: string): Promise<void> => {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("This device has no share sheet.")
  }

  const file = new File(Paths.cache, name)
  if (file.exists) {
    file.delete()
  }
  await file.write(text)
  await Sharing.shareAsync(file.uri, {
    dialogTitle: "ChipIn CSV export",
    mimeType: "text/csv",
  })
}
