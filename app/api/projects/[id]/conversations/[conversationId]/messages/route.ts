import type { NextRequest } from "next/server"

import { getRequestSession, errorResponse, notFound, unauthorized } from "@/lib/api-route"
import {
  appendChatEvent,
  getLatestChatRun,
  getOwnedChatConversation,
  listChatMessages,
  markStaleChatRunInterrupted,
} from "@/lib/agent/chat-store"
import { getProject } from "@/lib/projects"

const MAX_PAGE_SIZE = 50

export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/projects/[id]/conversations/[conversationId]/messages">
) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id: projectId, conversationId } = await ctx.params
  if (!(await getProject(session.user.id, projectId))) return notFound("Project not found.")
  if (!(await getOwnedChatConversation(session.user.id, projectId, conversationId))) return notFound("Conversation not found.")

  const rawBefore = request.nextUrl.searchParams.get("before")
  const rawLimit = request.nextUrl.searchParams.get("limit")
  const before = rawBefore === null ? undefined : Number(rawBefore)
  const limit = rawLimit === null ? 30 : Number(rawLimit)
  if (
    (before !== undefined && (!Number.isSafeInteger(before) || before < 1)) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_PAGE_SIZE
  ) {
    return errorResponse("Cursor atau ukuran halaman tidak valid.", 400)
  }

  const messages = await listChatMessages(conversationId, before, limit)
  let latestRun: Awaited<ReturnType<typeof getLatestChatRun>> | null = await getLatestChatRun(conversationId)
  if (latestRun && latestRun.updatedAt < new Date(Date.now() - 360_000)) {
    const interrupted = await markStaleChatRunInterrupted(latestRun.id, new Date(Date.now() - 360_000))
    if (interrupted) {
      await appendChatEvent(latestRun.id, "status", { state: "interrupted" })
      latestRun = null
    }
  }
  return Response.json({
    messages,
    hasOlder: messages.length === limit,
    nextBefore: messages[0]?.sequence ?? null,
    latestRun: latestRun && ["queued", "running", "awaiting_confirmation"].includes(latestRun.state)
      ? {
          id: latestRun.id,
          state: latestRun.state,
          pendingConfirmationId: latestRun.pendingConfirmationId,
          pendingAction: latestRun.pendingAction,
        }
      : null,
  })
}
