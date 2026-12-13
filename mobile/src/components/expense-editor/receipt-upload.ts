import type { Expense } from "@chipin/core/generated/model"
import { diagnosticEvents } from "@chipin/core/telemetry"
import { File, UploadType } from "expo-file-system"

import { ApiError } from "@/api/api-error"
import { getPutV1ExpensesByExpenseIdReceiptUrl } from "@/generated/api/client"
import { getSessionOrigin, getSessionToken } from "@/session/store"
import {
  captureTelemetrySnapshot,
  parseRequestId,
  reportDiagnosticEvents,
} from "@/telemetry/report"
import type { EditorReceipt } from "./receipt-field"

const parseBody = (body: string): unknown => {
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

// expo-file-system uploads the picked file natively, bypassing the mutator;
// diagnostics for it are reported here on the same terms as any API call.
export const uploadReceiptFile = async (
  expenseId: string,
  receipt: EditorReceipt
): Promise<Expense | null> => {
  const origin = getSessionOrigin()
  if (!origin) {
    throw new ApiError({
      data: null,
      headers: new Headers(),
      status: 0,
      statusText: "No server selected. Connect to your server first.",
    })
  }

  const snapshot = captureTelemetrySnapshot()
  const path = getPutV1ExpensesByExpenseIdReceiptUrl(expenseId)
  const startedAt = Date.now()
  const report = async (
    status: number | null,
    headers?: Headers
  ): Promise<void> => {
    const requestId =
      headers !== undefined
        ? parseRequestId(headers.get("x-request-id"))
        : undefined
    await reportDiagnosticEvents(
      snapshot,
      diagnosticEvents("PUT", path, status, Date.now() - startedAt),
      {
        duration_ms: Math.min(600000, Math.max(0, Date.now() - startedAt)),
        ...(requestId !== undefined ? { request_id: requestId } : {}),
        ...(status !== null ? { status } : {}),
      }
    )
  }

  const token = getSessionToken()
  let result: Awaited<ReturnType<File["upload"]>>
  try {
    result = await new File(receipt.uri).upload(
      new URL(path, origin).toString(),
      {
        fieldName: "file",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        httpMethod: "PUT",
        mimeType: receipt.mimeType,
        // On iOS, expo-file-system 58 creates its default background session off the
        // main thread, which stops the app.
        sessionType: "foreground",
        uploadType: UploadType.MULTIPART,
      }
    )
  } catch (error) {
    void report(null).catch(() => undefined)
    throw error
  }

  const headers = new Headers(result.headers)
  // Fire-and-forget like the mutator: diagnostics never delay the upload's
  // own result, and their failure is swallowed inside the relay.
  void report(result.status, headers).catch(() => undefined)

  if (result.status < 200 || result.status >= 300) {
    throw new ApiError({
      data: parseBody(result.body),
      headers,
      status: result.status,
      statusText: "",
    })
  }
  return parseBody(result.body) as Expense | null
}
