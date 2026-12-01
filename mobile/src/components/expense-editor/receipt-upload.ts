import { File, UploadType } from "expo-file-system"

import { ApiError } from "@/api/api-error"
import { getPutV1ExpensesByExpenseIdReceiptUrl } from "@/generated/api/client"
import type { EditorReceipt } from "@/lib/expense-editor-state"
import { getSessionOrigin, getSessionToken } from "@/session/store"

const parseBody = (body: string): unknown => {
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

// expo-file-system uploads the picked file natively; the generated multipart
// helper only types web Blobs.
export const uploadReceiptFile = async (
  expenseId: string,
  receipt: EditorReceipt
): Promise<void> => {
  const origin = getSessionOrigin()
  if (!origin) {
    throw new ApiError({
      data: null,
      headers: new Headers(),
      status: 0,
      statusText: "No server selected. Connect to your server first.",
    })
  }

  const token = getSessionToken()
  const result = await new File(receipt.uri).upload(
    new URL(
      getPutV1ExpensesByExpenseIdReceiptUrl(expenseId),
      origin
    ).toString(),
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

  if (result.status < 200 || result.status >= 300) {
    throw new ApiError({
      data: parseBody(result.body),
      headers: new Headers(result.headers),
      status: result.status,
      statusText: "",
    })
  }
}
