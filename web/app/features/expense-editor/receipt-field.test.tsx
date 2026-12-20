import { renderToStaticMarkup } from "react-dom/server"
import { expect, test, vi } from "vitest"
import { ReceiptField } from "./receipt-field"

test("links a selected PDF without trying to decode it as an image", () => {
  const file = new File(["%PDF-1.4"], "Dinner.pdf", {
    type: "application/pdf",
  })
  const markup = renderToStaticMarkup(
    <ReceiptField
      file={file}
      onFile={vi.fn()}
      onRemove={vi.fn()}
      previewUrl="blob:receipt"
      receiptUrl="/previous-receipt"
      removeReceipt={false}
    />
  )

  expect(markup).toContain("Dinner.pdf")
  expect(markup).toContain("PDF document")
  expect(markup).toContain('href="blob:receipt"')
  expect(markup).not.toContain("/previous-receipt")
  expect(markup).not.toContain("<img")
})
