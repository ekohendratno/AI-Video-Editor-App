import "server-only"

import { existsSync, mkdirSync } from "node:fs"
import { stat } from "node:fs/promises"
import path from "node:path"

import type { RenderFramesOutput, RenderFramesPayload } from "@/lib/export/types"

const SERVE_URL = path.join(process.cwd(), ".remotion-bundle")
const FRAME_TIMEOUT_MS = 60_000

/**
 * Memastikan bundle Remotion (.remotion-bundle) sudah tersedia.
 * Jika belum, otomatis build bundle Remotion.
 */
export async function ensureRemotionBundle(): Promise<string> {
  if (existsSync(SERVE_URL) && existsSync(path.join(SERVE_URL, "index.html"))) {
    return SERVE_URL
  }

  const { execFile } = await import("node:child_process")
  const { promisify } = await import("node:util")
  const execFileAsync = promisify(execFile)

  console.log("Mempersiapkan bundle Remotion via script...")
  await execFileAsync("node", [path.join(process.cwd(), "scripts", "bundle-remotion.mjs")], {
    cwd: process.cwd(),
    timeout: 120_000,
  })
  console.log("Bundle Remotion siap di:", SERVE_URL)
  return SERVE_URL
}

/**
 * Render frame stills secara lokal di PC menggunakan @remotion/renderer.
 * Mengembalikan array JPEG base64 dan informasi error per frame jika ada.
 */
export async function renderFramesLocally(payload: RenderFramesPayload): Promise<RenderFramesOutput> {
  const serveUrl = await ensureRemotionBundle()
  const { openBrowser, renderStill, selectComposition } = await import("@remotion/renderer")

  const inputProps = {
    doc: payload.doc,
    width: payload.width,
    height: payload.height,
    fps: payload.fps,
    durationInFrames: payload.durationInFrames,
  }

  const chrome = process.env.PUPPETEER_EXECUTABLE_PATH ?? null
  const chromeMode = chrome ? "chrome-for-testing" : "headless-shell"
  const browser = await openBrowser("chrome", { browserExecutable: chrome, chromeMode })

  try {
    const composition = await selectComposition({
      serveUrl,
      id: "Main",
      inputProps,
      puppeteerInstance: browser,
      chromeMode,
    })

    const scale = Math.min(1, payload.size / Math.max(payload.width, payload.height))
    const frames: RenderFramesOutput["frames"] = []

    for (const frame of payload.frames) {
      try {
        const { buffer } = await renderStill({
          serveUrl,
          composition,
          inputProps,
          frame,
          imageFormat: "jpeg",
          jpegQuality: 75,
          scale,
          timeoutInMilliseconds: FRAME_TIMEOUT_MS,
          puppeteerInstance: browser,
          chromeMode,
        })

        frames.push({
          frame,
          jpeg: buffer ? buffer.toString("base64") : null,
          error: buffer ? null : "Tidak ada data gambar yang dihasilkan.",
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[render-frames] Frame ${frame} gagal:`, message)
        frames.push({ frame, jpeg: null, error: message.slice(0, 500) })
      }
    }

    return { frames }
  } finally {
    await browser.close({ silent: true })
  }
}

export interface LocalExportPayload {
  exportId: string
  projectId: string
  projectName: string
  userId: string
  doc: any
  width: number
  height: number
  fps: number
  durationInFrames: number
  /** Internal render/test output location; chat/export tools leave this unset. */
  outputDirectory?: string
}

export interface LocalExportResult {
  exportId: string
  filePath: string
  url: string
  durationInFrames: number
  durationSeconds: number
  width: number
  height: number
  fps: number
  fileSizeBytes: number
}

/**
 * Render video penuh menjadi file MP4 (H.264 + AAC 30 FPS) secara lokal.
 * Disimpan di public/exports/<exportId>.mp4 sehingga langsung bisa diakses atau diunduh.
 */
export async function renderVideoLocally(
  payload: LocalExportPayload,
  onProgress?: (progress: number) => void
): Promise<LocalExportResult> {
  const serveUrl = await ensureRemotionBundle()
  const { openBrowser, renderMedia, selectComposition } = await import("@remotion/renderer")

  const exportsDir = payload.outputDirectory ?? path.join(process.cwd(), "public", "exports")
  if (!existsSync(exportsDir)) {
    mkdirSync(exportsDir, { recursive: true })
  }

  const outputMp4Path = path.join(exportsDir, `${payload.exportId}.mp4`)

  const inputProps = {
    doc: payload.doc,
    width: payload.width,
    height: payload.height,
    fps: payload.fps,
    durationInFrames: payload.durationInFrames,
  }

  const chrome = process.env.PUPPETEER_EXECUTABLE_PATH ?? null
  const browser = {
    browserExecutable: chrome,
    chromeMode: chrome ? "chrome-for-testing" : "headless-shell",
  } as const

  const composition = await selectComposition({
    serveUrl,
    id: "Main",
    inputProps,
    ...browser,
  })

  let lastProgressReport = 0
  await renderMedia({
    serveUrl,
    composition,
    inputProps,
    codec: "h264",
    audioCodec: "aac",
    outputLocation: outputMp4Path,
    timeoutInMilliseconds: 120_000,
    ...browser,
    onProgress: ({ progress }) => {
      const now = Date.now()
      if (now - lastProgressReport > 500) {
        lastProgressReport = now
        if (onProgress) onProgress(progress)
      }
    },
  })

  const fileStats = await stat(outputMp4Path)
  const durationSec = payload.durationInFrames / payload.fps

  return {
    exportId: payload.exportId,
    filePath: outputMp4Path,
    url: payload.outputDirectory ? outputMp4Path : `/exports/${payload.exportId}.mp4`,
    durationInFrames: payload.durationInFrames,
    durationSeconds: Number(durationSec.toFixed(2)),
    width: payload.width,
    height: payload.height,
    fps: payload.fps,
    fileSizeBytes: fileStats.size,
  }
}
