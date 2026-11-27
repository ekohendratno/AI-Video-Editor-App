import "server-only"

import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PREVIEW_BYTES = 8 * 1024 * 1024

function assertUuid(value: string) {
  if (!UUID.test(value)) throw new Error("Invalid chat preview ID.")
}

function previewDirectory() {
  const root = process.env.INIT_CWD || process.cwd()
  return path.resolve(root, process.env.MOTION_CHAT_PREVIEWS_DIR || "storage/chat-previews")
}

function previewPath(runId: string, previewId: string) {
  assertUuid(runId)
  assertUuid(previewId)
  return path.join(previewDirectory(), runId, `${previewId}.jpg`)
}

export async function saveChatFramePreview(runId: string, data: string) {
  assertUuid(runId)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error("Invalid JPEG preview data.")
  const bytes = Buffer.from(data, "base64")
  if (!bytes.length || bytes.length > MAX_PREVIEW_BYTES) throw new Error("Chat preview exceeded the 8 MB size limit.")
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error("Chat frame preview is not a valid JPEG.")

  const id = crypto.randomUUID()
  const filePath = previewPath(runId, id)
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, bytes, { flag: "wx" })
  return id
}

export async function readChatFramePreview(runId: string, previewId: string) {
  return readFile(previewPath(runId, previewId))
}

export async function removeChatRunPreviews(runId: string) {
  assertUuid(runId)
  await rm(path.join(previewDirectory(), runId), { recursive: true, force: true })
}
