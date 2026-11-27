import type { NextRequest } from "next/server"

import { getRequestSession, errorResponse, notFound, unauthorized } from "@/lib/api-route"
import { getOwnedChatRun, setChatConfirmationDecision } from "@/lib/agent/chat-store"
import { getProject } from "@/lib/projects"

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/projects/[id]/conversations/[conversationId]/runs/[runId]/confirm">
) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id: projectId, conversationId, runId } = await ctx.params
  if (!(await getProject(session.user.id, projectId))) return notFound("Project not found.")
  const run = await getOwnedChatRun(session.user.id, projectId, runId)
  if (!run || run.conversationId !== conversationId) return notFound("Chat run not found.")

  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== "object" || !("confirmationId" in body) || !("approved" in body)) {
    return errorResponse("Konfirmasi tidak valid.", 400)
  }
  const { confirmationId, approved } = body as { confirmationId?: unknown; approved?: unknown }
  if (typeof confirmationId !== "string" || typeof approved !== "boolean") {
    return errorResponse("Konfirmasi tidak valid.", 400)
  }
  const decision = approved ? "approved" : "rejected"
  if (!(await setChatConfirmationDecision(runId, confirmationId, decision))) {
    return errorResponse("Konfirmasi sudah kedaluwarsa, diproses, atau tidak sesuai.", 409)
  }
  return Response.json({ accepted: true })
}
