import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { exportDownloadUrl, exportFilePath, persistLocalExport, removeLocalExport } from "@/lib/export/local-storage"

const exportId = "64db5832-dc41-4ab8-88b2-44fd75a91ddd"

describe("local export storage", () => {
  let directory: string
  let previousDirectory: string | undefined

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "motion-export-"))
    previousDirectory = process.env.MOTION_EXPORTS_DIR
    process.env.MOTION_EXPORTS_DIR = directory
  })

  afterEach(async () => {
    if (previousDirectory === undefined) delete process.env.MOTION_EXPORTS_DIR
    else process.env.MOTION_EXPORTS_DIR = previousDirectory
    await rm(directory, { recursive: true, force: true })
  })

  it("stores the rendered file and returns its app download URL", async () => {
    const source = path.join(directory, "rendered.mp4")
    await writeFile(source, "video")

    const url = await persistLocalExport(source, exportId)

    expect(url).toBe(exportDownloadUrl(exportId))
    expect(await readFile(exportFilePath(exportId), "utf8")).toBe("video")
  })

  it("rejects IDs that could escape the export directory", () => {
    expect(() => exportFilePath("../outside")).toThrow("Invalid export ID.")
    expect(() => exportDownloadUrl("../outside")).toThrow("Invalid export ID.")
  })

  it("removes a project's local export and any pending copy", async () => {
    const file = exportFilePath(exportId)
    await writeFile(file, "video")
    await writeFile(`${file}.tmp`, "pending")

    await removeLocalExport(exportId)

    await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" })
    await expect(readFile(`${file}.tmp`)).rejects.toMatchObject({ code: "ENOENT" })
  })
})
