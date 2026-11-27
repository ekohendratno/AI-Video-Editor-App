import type { NextRequest } from "next/server"

import { getRequestSession, errorResponse, notFound, unauthorized } from "@/lib/api-route"
import { removeChatRunPreviews } from "@/lib/agent/chat-preview-storage"
import { deleteChatConversation, getOwnedChatConversation, renameChatConversation } from "@/lib/agent/chat-store"
import { getProject } from "@/lib/projects"

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/projects/[id]/conversations/[conversationId]">) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id: projectId, conversationId } = await ctx.params
  if (!(await getProject(session.user.id, projectId))) return notFound("Project not found.")

  const body: unknown = await request.json().catch(() => null)
  const title = body && typeof body === "object" && "title" in body && typeof body.title === "string"
    ? body.title.trim()
    : ""
  if (!title || title.length > 191) return errorResponse("Judul percakapan harus 1–191 karakter.", 400)
  if (!(await getOwnedChatConversation(session.user.id, projectId, conversationId))) return notFound("Conversation not found.")
  if (!(await renameChatConversation(session.user.id, projectId, conversationId, title))) return notFound("Conversation not found.")
  return Response.json({ conversation: { id: conversationId, title } })
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/projects/[id]/conversations/[conversationId]">) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id: projectId, conversationId } = await ctx.params
  if (!(await getProject(session.user.id, projectId))) return notFound("Project not found.")
  if (!(await getOwnedChatConversation(session.user.id, projectId, conversationId))) return notFound("Conversation not found.")
  const result = await deleteChatConversation(session.user.id, projectId, conversationId)
  if (result.status === "not-found") return notFound("Conversation not found.")
  if (result.status === "active") return errorResponse("Percakapan tidak dapat dihapus saat AI masih bekerja atau menunggu persetujuan.", 409)

  const cleanup = await Promise.allSettled(result.runIds.map(removeChatRunPreviews))
  const cleanupWarning = cleanup.some((item) => item.status === "rejected")
  if (cleanupWarning) {
    console.error("Failed to remove local chat previews for deleted conversation", {
      conversationId,
      runIds: result.runIds.filter((_, index) => cleanup[index]?.status === "rejected"),
      errors: cleanup.filter((item) => item.status === "rejected").map((item) => item.reason),
    })
  }
  return Response.json({ deleted: true, cleanupWarning })
}
