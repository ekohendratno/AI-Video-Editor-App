import type { NextRequest } from "next/server"

import { getRequestSession, errorResponse, notFound, unauthorized } from "@/lib/api-route"
import { createChatConversation, listChatConversations } from "@/lib/agent/chat-store"
import { getProject } from "@/lib/projects"

export async function GET(request: NextRequest, ctx: RouteContext<"/api/projects/[id]/conversations">) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id: projectId } = await ctx.params
  const project = await getProject(session.user.id, projectId)
  if (!project) return notFound("Project not found.")

  const conversations = await listChatConversations(session.user.id, projectId)
  return Response.json({ conversations })
}

export async function POST(request: NextRequest, ctx: RouteContext<"/api/projects/[id]/conversations">) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id: projectId } = await ctx.params
  const project = await getProject(session.user.id, projectId)
  if (!project) return notFound("Project not found.")

  const body: unknown = await request.json().catch(() => null)
  const title =
    body && typeof body === "object" && "title" in body && typeof body.title === "string"
      ? body.title.trim()
      : "Percakapan baru"
  if (!title || title.length > 191) return errorResponse("Judul percakapan harus 1–191 karakter.", 400)

  const conversation = await createChatConversation(session.user.id, projectId, title)
  return Response.json({ conversation }, { status: 201 })
}
