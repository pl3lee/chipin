import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export function uploadDir(): string {
  return process.env.UPLOAD_DIR ?? path.join(process.cwd(), "data", "uploads");
}

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};

export async function saveUpload(input: {
  data: Uint8Array;
  mimeType: string;
  filename: string;
}): Promise<{ storageKey: string; sizeBytes: number }> {
  const fromName = path.extname(input.filename).replace(".", "");
  const ext = EXT[input.mimeType] ?? (fromName === "" ? "bin" : fromName);
  const storageKey = `${randomUUID()}.${ext}`;
  const dir = uploadDir();
  await mkdir(dir, { recursive: true });
  await writeFile(uploadPath(storageKey), input.data);
  return { storageKey, sizeBytes: input.data.byteLength };
}

/** Resolve a key inside the upload dir. String concat keeps bundlers from tracing the tree. */
function uploadPath(storageKey: string): string {
  return `${uploadDir().replace(/\/+$/, "")}/${path.basename(storageKey)}`;
}

export async function readUpload(storageKey: string): Promise<Buffer> {
  return readFile(uploadPath(storageKey));
}

export async function deleteUpload(storageKey: string): Promise<void> {
  await unlink(uploadPath(storageKey)).catch(() => undefined);
}

export function isAllowedMime(mimeType: string): boolean {
  return mimeType in EXT;
}
