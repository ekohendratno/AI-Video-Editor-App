import { getRequestSession, notFound, unauthorized } from "@/lib/api-route"
import { readChatFramePreview } from "@/lib/agent/chat-preview-storage"
import { getOwnedChatRun } from "@/lib/agent/chat-store"

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/projects/[id]/conversations/[conversationId]/runs/[runId]/previews/[previewId]">
) {
  const session = await getRequestSession(_request)
  if (!session) return unauthorized()

  const { id: projectId, conversationId, runId, previewId } = await ctx.params
  const run = await getOwnedChatRun(session.user.id, projectId, runId)
  if (!run || run.conversationId !== conversationId) return notFound("Chat preview not found.")

  try {
    const bytes = await readChatFramePreview(runId, previewId)
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "image/jpeg",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return notFound("Chat preview not found.")
    }
    throw error
  }
}
