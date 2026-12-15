import { FileText, ImagePlus, Trash2 } from "lucide-react"
import { useRef, useState } from "react"

import { Button } from "~/components/ui/button"
import { cn } from "~/lib/utils"

export type ReceiptFieldProps = {
  file: File | null
  onFile: (file: File) => void
  onRemove: () => void
  previewUrl: string | null
  receiptUrl: string | null
  removeReceipt: boolean
}

export function ReceiptField({
  file,
  onFile,
  onRemove,
  previewUrl,
  receiptUrl,
  removeReceipt,
}: ReceiptFieldProps) {
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const attached = file !== null || (receiptUrl !== null && !removeReceipt)

  const pick = () => inputRef.current?.click()

  return (
    <div className="flex items-center gap-3 border-border border-t pt-3">
      <button
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 text-left transition-colors",
          dragOver && "bg-accent/60"
        )}
        onClick={pick}
        onDragLeave={() => setDragOver(false)}
        onDragOver={(event) => {
          event.preventDefault()
          setDragOver(true)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDragOver(false)
          const dropped = event.dataTransfer.files[0]
          if (dropped) {
            onFile(dropped)
          }
        }}
        type="button"
      >
        {previewUrl ? (
          <img
            alt="Receipt preview"
            className="size-8 shrink-0 rounded-md object-cover"
            src={previewUrl}
          />
        ) : receiptUrl && !removeReceipt ? (
          <FileText className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <ImagePlus className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">
            {file
              ? file.name
              : receiptUrl && !removeReceipt
                ? "Receipt attached"
                : "Attach a receipt"}
          </span>
          <span className="block text-muted-foreground text-xs">
            Drag, drop or paste an image or PDF up to 10 MB.
          </span>
        </span>
      </button>
      <input
        accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
        className="hidden"
        onChange={(event) => {
          const picked = event.target.files?.[0]
          if (picked) {
            onFile(picked)
          }
          event.target.value = ""
        }}
        ref={inputRef}
        type="file"
      />
      <span className="flex shrink-0 flex-col items-end gap-1">
        <Button onClick={pick} size="sm" type="button" variant="outline">
          {attached ? "Replace" : "Attach"}
        </Button>
        {attached ? (
          <span className="flex items-center gap-1">
            {receiptUrl && !removeReceipt ? (
              <a
                className="text-muted-foreground text-xs underline underline-offset-2 hover:text-foreground"
                href={receiptUrl}
                rel="noreferrer"
                target="_blank"
              >
                View
              </a>
            ) : null}
            <Button
              aria-label="Remove receipt"
              onClick={onRemove}
              size="icon-xs"
              type="button"
              variant="ghost"
            >
              <Trash2 />
            </Button>
          </span>
        ) : null}
      </span>
    </div>
  )
}
