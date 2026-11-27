import type { NextRequest } from "next/server"

import { getRequestSession, errorResponse, notFound, unauthorized } from "@/lib/api-route"
import {
  ActiveChatRunError,
  createUserMessageAndChatRun,
  getOwnedChatConversation,
  type ChatProvider,
} from "@/lib/agent/chat-store"
import { getAnthropicCompatibleConfig } from "@/lib/agent/anthropic-config"
import { getProject } from "@/lib/projects"
import { listMedia } from "@/lib/media"
import type { Media } from "@/types/project"

const MAX_MESSAGE_LENGTH = 20_000

function isAttachment(value: unknown): value is { id: string } {
  return value !== null && typeof value === "object" && "id" in value && typeof value.id === "string" && value.id.length > 0
}

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/projects/[id]/conversations/[conversationId]/runs">
) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id: projectId, conversationId } = await ctx.params
  const project = await getProject(session.user.id, projectId)
  if (!project) return notFound("Project not found.")
  if (!(await getOwnedChatConversation(session.user.id, projectId, conversationId))) return notFound("Conversation not found.")

  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== "object") return errorResponse("Isi pesan tidak valid.", 400)
  const { message, provider, requestId, attachments } = body as {
    message?: unknown
    provider?: unknown
    requestId?: unknown
    attachments?: unknown
  }
  if (typeof message !== "string" || !message.trim() || message.length > MAX_MESSAGE_LENGTH) {
    return errorResponse(`Pesan wajib diisi dan maksimal ${MAX_MESSAGE_LENGTH} karakter.`, 400)
  }
  if (provider !== "local" && provider !== "anthropic") return errorResponse("Provider chat tidak valid.", 400)
  if (typeof requestId !== "string" || requestId.length < 1 || requestId.length > 191) {
    return errorResponse("requestId diperlukan untuk mencegah pesan terkirim dua kali.", 400)
  }
  if (provider === "anthropic" && !getAnthropicCompatibleConfig()) {
    console.error("Chat model is unavailable: configure ANTHROPIC_AUTH_TOKEN or ANTHROPIC_API_KEY on the server.")
    return errorResponse("AI sedang tidak tersedia. Coba lagi nanti.", 503)
  }
  if (attachments !== undefined && (!Array.isArray(attachments) || attachments.length > 20 || !attachments.every(isAttachment))) {
    return errorResponse("Daftar lampiran tidak valid.", 400)
  }

  const projectMedia = attachments?.length ? await listMedia(projectId) : []
  const references = (attachments ?? [])
    .map((attachment: { id: string }) => projectMedia.find((media) => media.id === attachment.id))
    .filter((media): media is Media => Boolean(media))
  if (references.length !== (attachments?.length ?? 0)) {
    return errorResponse("Satu atau beberapa lampiran tidak ditemukan di proyek ini.", 400)
  }

  const attachmentMetadata = references.map(({ id, name, kind }) => ({ id, name, kind }))
  const storedContent = references.length
    ? `${message.trim()}\n\n[File referensi yang dilampirkan dan tersedia di Media proyek]\n${references
        .map((media) => `- ${media.id}: ${media.name} (${media.kind})`)
        .join("\n")}\nGunakan tool media untuk memeriksa file yang relevan sebelum mengedit.`
    : message.trim()

  try {
    const result = await createUserMessageAndChatRun({
      userId: session.user.id,
      projectId,
      conversationId,
      requestId,
      provider: provider as ChatProvider,
      content: storedContent,
      metadata: attachmentMetadata.length ? { attachments: attachmentMetadata } : undefined,
    })
    return Response.json({ run: result.run, message: result.message }, { status: result.created ? 201 : 200 })
  } catch (error) {
    if (error instanceof ActiveChatRunError) return errorResponse(error.message, 409)
    throw error
  }
}
