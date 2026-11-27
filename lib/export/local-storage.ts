import { copyFile, mkdir, rename, rm } from "node:fs/promises"
import path from "node:path"

const EXPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assertExportId(exportId: string) {
  if (!EXPORT_ID.test(exportId)) throw new Error("Invalid export ID.")
}

export function exportStorageDirectory() {
  const root = process.env.INIT_CWD || process.cwd()
  const configuredDirectory = process.env.MOTION_EXPORTS_DIR || "storage/exports"
  return path.resolve(root, configuredDirectory)
}

export function exportFilePath(exportId: string) {
  assertExportId(exportId)
  return path.join(exportStorageDirectory(), `${exportId}.mp4`)
}

export function exportDownloadUrl(exportId: string) {
  assertExportId(exportId)
  return `/api/share/${exportId}/file`
}

export async function removeLocalExport(exportId: string) {
  await rm(exportFilePath(exportId), { force: true })
  await rm(`${exportFilePath(exportId)}.tmp`, { force: true })
}

export async function persistLocalExport(sourcePath: string, exportId: string) {
  const filePath = exportFilePath(exportId)
  const pendingPath = `${filePath}.tmp`
  await mkdir(path.dirname(filePath), { recursive: true })

  try {
    await copyFile(sourcePath, pendingPath)
    await rename(pendingPath, filePath)
  } catch (error) {
    await rm(pendingPath, { force: true })
    throw error
  }

  return exportDownloadUrl(exportId)
}
