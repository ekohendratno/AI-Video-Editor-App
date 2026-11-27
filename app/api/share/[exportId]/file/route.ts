import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { Readable } from "node:stream"

import type { NextRequest } from "next/server"

import { exportFilePath } from "@/lib/export/local-storage"
import { getSharedExport } from "@/lib/exports"
import { notFound } from "@/lib/api-route"

type ByteRange = { start: number; end: number }

function parseRange(value: string | null, size: number): ByteRange | null | "invalid" {
  if (!value) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || (!match[1] && !match[2])) return "invalid"

  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[2] && match[1] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) return "invalid"
  return { start, end }
}

async function serveFile(request: NextRequest, ctx: RouteContext<"/api/share/[exportId]/file">) {
  const { exportId } = await ctx.params
  const shared = await getSharedExport(exportId)
  if (!shared || shared.mp4Url !== `/api/share/${exportId}/file`) return notFound("This video isn't available.")

  let fileInfo
  try {
    fileInfo = await stat(exportFilePath(exportId))
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return notFound("This video file isn't available.")
    }
    throw error
  }
  if (!fileInfo.isFile() || fileInfo.size === 0) return notFound("This video file isn't available.")

  const range = parseRange(request.headers.get("range"), fileInfo.size)
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${fileInfo.size}`, "Accept-Ranges": "bytes" },
    })
  }

  const start = range?.start ?? 0
  const end = range?.end ?? fileInfo.size - 1
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Content-Disposition": `inline; filename="${exportId}.mp4"`,
    "Content-Length": String(end - start + 1),
    "Content-Type": "video/mp4",
  })
  if (range) headers.set("Content-Range", `bytes ${start}-${end}/${fileInfo.size}`)

  const body =
    request.method === "HEAD"
      ? null
      : (Readable.toWeb(createReadStream(exportFilePath(exportId), { start, end })) as ReadableStream<Uint8Array>)
  return new Response(body, { status: range ? 206 : 200, headers })
}

export async function GET(request: NextRequest, ctx: RouteContext<"/api/share/[exportId]/file">) {
  return serveFile(request, ctx)
}

export async function HEAD(request: NextRequest, ctx: RouteContext<"/api/share/[exportId]/file">) {
  return serveFile(request, ctx)
}
