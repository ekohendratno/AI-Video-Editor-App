import type { NextRequest } from "next/server"

import { getRequestSession, errorResponse, notFound, unauthorized } from "@/lib/api-route"
import { getOwnedChatRun, listChatEvents } from "@/lib/agent/chat-store"
import { getProject } from "@/lib/projects"

export const maxDuration = 300

const PING_MS = 15_000
const MAX_STREAM_MS = 280_000
const POLL_MS = 800
const TERMINAL_STATES = new Set(["completed", "failed", "cancelled", "interrupted"])

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
    signal.addEventListener("abort", done, { once: true })
  })
}

export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/projects/[id]/conversations/[conversationId]/runs/[runId]/events">
) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id: projectId, conversationId, runId } = await ctx.params
  if (!(await getProject(session.user.id, projectId))) return notFound("Project not found.")
  const run = await getOwnedChatRun(session.user.id, projectId, runId)
  if (!run || run.conversationId !== conversationId) return notFound("Chat run not found.")

  const rawAfter = request.nextUrl.searchParams.get("after") ?? request.headers.get("last-event-id") ?? "0"
  const afterSequence = Number(rawAfter)
  if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) return errorResponse("Event cursor tidak valid.", 400)

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sequence = afterSequence
      let lastPing = Date.now()
      const deadline = Date.now() + MAX_STREAM_MS
      try {
        controller.enqueue(encoder.encode(`event: run\ndata: ${JSON.stringify({ id: run.id, state: run.state })}\n\n`))
        while (!request.signal.aborted && Date.now() < deadline) {
          const events = await listChatEvents(runId, sequence)
          for (const event of events) {
            sequence = event.sequence
            controller.enqueue(
              encoder.encode(`id: ${event.sequence}\nevent: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`)
            )
          }
          const current = await getOwnedChatRun(session.user.id, projectId, runId)
          if (!current) break
          if (TERMINAL_STATES.has(current.state) && events.length === 0) break
          if (Date.now() - lastPing >= PING_MS) {
            controller.enqueue(encoder.encode(": ping\n\n"))
            lastPing = Date.now()
          }
          await wait(POLL_MS, request.signal)
        }
      } catch (error) {
        if (!request.signal.aborted) {
          console.error("Chat event stream failed", error)
          controller.enqueue(encoder.encode(`event: stream-error\ndata: ${JSON.stringify({ message: "Gagal memuat progres chat." })}\n\n`))
        }
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
