import type { NextRequest } from "next/server"

import { errorResponse, getRequestSession, unauthorized } from "@/lib/api-route"
import { executeLocalChat, type ChatMessage } from "@/lib/agent/chat-engine"
import {
  chatToolTitle,
  anthropicContentFromToolResult,
  anthropicToolDefinitions,
  executeChatTool,
  isChatToolDestructive,
  isChatToolReadOnly,
} from "@/lib/agent/chat-tools"
import { renderChatQualityPass } from "@/lib/agent/chat-qa"
import {
  needsTimelineReplacementConfirmation,
  parseTimelineReplacement,
  requiresLocalChatConfirmation,
} from "@/lib/agent/chat-quality"
import { CHAT_SYSTEM_PROMPT } from "@/lib/agent/design-kit"
import { getAnthropicCompatibleConfig } from "@/lib/agent/anthropic-config"
import { saveChatFramePreview } from "@/lib/agent/chat-preview-storage"
import { topicSpecForRequest } from "@/lib/agent/topic-video-content"
import {
  appendChatEvent,
  appendChatMessage,
  claimQueuedChatRun,
  getChatRun,
  getChatMessage,
  getOwnedChatRun,
  listChatMessages,
  updateChatRun,
} from "@/lib/agent/chat-store"
import { getProjectWithDoc } from "@/lib/projects"
import type { ProjectWithDoc } from "@/types/project"

export const maxDuration = 300

type AnthropicBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: ReturnType<typeof anthropicContentFromToolResult>; is_error?: boolean }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } }

type AnthropicMessage = { role: "user" | "assistant"; content: string | AnthropicBlock[] }
type AnthropicResponse = { content?: AnthropicBlock[]; stop_reason?: string }

const MAX_CHAT_TURNS = 16
const MAX_TOOL_CALLS = 24
const MAX_QA_ITERATIONS = 3
const CHAT_TOOLS = anthropicToolDefinitions()

class ChatProviderError extends Error {
  constructor(readonly status: number) {
    super(`Anthropic-compatible provider returned HTTP ${status}.`)
    this.name = "ChatProviderError"
  }
}

export async function POST(request: NextRequest) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const body = await request.json().catch(() => null)
  if (!body || typeof body.projectId !== "string" || typeof body.conversationId !== "string" || typeof body.runId !== "string") {
    return errorResponse("Parameter projectId, conversationId, dan runId diperlukan.", 400)
  }

  const { projectId, conversationId, runId } = body as {
    projectId: string
    conversationId: string
    runId: string
  }
  const project = await getProjectWithDoc(session.user.id, projectId)
  if (!project) return errorResponse("Project tidak ditemukan.", 404)
  const run = await getOwnedChatRun(session.user.id, projectId, runId)
  if (!run || run.conversationId !== conversationId) return errorResponse("Chat run tidak ditemukan.", 404)
  if (run.state !== "queued") return errorResponse("Chat run ini sudah dimulai atau telah selesai.", 409)

  const userMessage = await getChatMessage(run.userMessageId)
  if (!userMessage) return errorResponse("Pesan chat untuk run ini tidak ditemukan.", 404)
  const storedMessages = await listChatMessages(conversationId, undefined, 50)
  const history: ChatMessage[] = storedMessages
    .filter((item) => item.id !== userMessage.id)
    .map((item) => ({ role: item.role, content: item.content }))
  const message = userMessage.content

  const replacementTopic = parseTimelineReplacement(message)
  const recognizedTopic = Boolean(topicSpecForRequest(replacementTopic ?? message))
  if (needsTimelineReplacementConfirmation(message, project.doc.clips.length, recognizedTopic)) {
    const reply = `Timeline proyek ini sudah berisi ${project.doc.clips.length} klip. Membuat video baru akan mengganti semua klip tersebut. Untuk melanjutkan, kirim ulang permintaan dengan format: "Ganti timeline: ${message}".`
    if (!(await claimQueuedChatRun(run.id))) return errorResponse("Chat run ini sudah dimulai atau telah selesai.", 409)
    await appendChatMessage({ conversationId, role: "assistant", content: reply })
    await updateChatRun(run.id, { state: "completed", finishedAt: new Date() })
    await appendChatEvent(run.id, "assistant_message", { content: reply })
    await appendChatEvent(run.id, "status", { state: "completed" })
    return Response.json({ reply, actions: [] })
  }

  const anthropicConfig = getAnthropicCompatibleConfig()
  if (run.provider === "anthropic" && !anthropicConfig) {
    if (await claimQueuedChatRun(run.id)) {
      const message = "AI sedang tidak tersedia. Coba lagi nanti."
      console.error("Chat model is unavailable: configure ANTHROPIC_AUTH_TOKEN or ANTHROPIC_API_KEY on the server.")
      await appendChatMessage({ conversationId, role: "assistant", content: message })
      await updateChatRun(run.id, { state: "failed", error: message, finishedAt: new Date() })
      await appendChatEvent(run.id, "run_error", { message })
      await appendChatEvent(run.id, "status", { state: "failed" })
    }
    return errorResponse("AI sedang tidak tersedia. Coba lagi nanti.", 503)
  }
  if (!(await claimQueuedChatRun(run.id))) return errorResponse("Chat run ini sudah dimulai atau telah selesai.", 409)
  const references = Array.isArray(userMessage.metadata?.attachments)
    ? userMessage.metadata.attachments
        .map((attachment) => (attachment && typeof attachment === "object" ? attachment as { id?: unknown; name?: unknown; kind?: unknown } : null))
        .filter((attachment): attachment is { id: string; name: string; kind: string } =>
          typeof attachment?.id === "string" && typeof attachment.name === "string" && typeof attachment.kind === "string")
    : []

  try {
    await appendChatEvent(run.id, "status", { state: "running" })
    let result
    if (run.provider === "anthropic") {
      result = await callAnthropicClaude(
        anthropicConfig!,
        session.user.id,
        project,
        message,
        history,
        request.signal,
        async (event, payload) => appendChatEvent(run.id, event, payload),
        run.id
      )
    } else {
      const needsApproval = requiresLocalChatConfirmation(message)
      const approved = needsApproval
        ? await waitForDestructiveApproval(
            run.id,
            { type: "tool_use", id: crypto.randomUUID(), name: "delete_clip", input: { instruction: message } },
            async (event, payload) => appendChatEvent(run.id, event, payload),
            request.signal
          )
        : true
      result = approved
        ? await executeLocalChat(session.user.id, project, message)
        : { reply: "Tindakan tidak disetujui. Tidak ada perubahan yang dilakukan.", actions: [] }
      await appendChatEvent(run.id, "local_result", {
        actions: result.actions,
        summary: result.reply.slice(0, 1000),
      })
      if (references.length) {
        result.reply += `\n\nFile referensi tersimpan di Media proyek: ${references.map((item) => `**${item.name}**`).join(", ")}. Mode Local dapat memakai file sebagai aset, tetapi belum menganalisis isi visual atau audionya.`
      }
    }

    await appendChatMessage({
      conversationId,
      role: "assistant",
      content: result.reply,
      metadata: result.actions.length ? { actions: result.actions } : undefined,
    })
    await updateChatRun(run.id, { state: "completed", finishedAt: new Date() })
    await appendChatEvent(run.id, "assistant_message", { content: result.reply, actions: result.actions })
    await appendChatEvent(run.id, "status", { state: "completed" })
    return Response.json(result)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Gagal memproses pesan chat."
    const safeMessage = anthropicConfig ? message.replaceAll(anthropicConfig.apiKey, "[REDACTED]") : message
    console.error("Chat engine error", { runId: run.id, error: safeMessage.slice(0, 1000) })
    const state = request.signal.aborted ? "cancelled" : "failed"
    const userMessage = state === "cancelled"
      ? "Pembuatan video dihentikan."
      : err instanceof ChatProviderError && err.status === 429
        ? "AI sedang ramai. Coba lagi beberapa saat."
        : "AI sedang tidak tersedia. Coba lagi nanti."
    try {
      await appendChatMessage({ conversationId, role: "assistant", content: userMessage })
      await updateChatRun(run.id, { state, error: safeMessage.slice(0, 1000), finishedAt: new Date() })
      await appendChatEvent(run.id, "run_error", { message: userMessage })
      await appendChatEvent(run.id, "status", { state })
    } catch (persistenceError) {
      console.error("Could not save terminal state for chat run", { runId: run.id, persistenceError })
    }
    return errorResponse(userMessage, err instanceof ChatProviderError ? err.status : 500)
  }
}

/**
 * Anthropic-compatible model call with tool use and server-side credentials.
 */
async function callAnthropicClaude(
  config: NonNullable<ReturnType<typeof getAnthropicCompatibleConfig>>,
  userId: string,
  project: ProjectWithDoc,
  message: string,
  history: ChatMessage[],
  signal: AbortSignal,
  onProgress?: (type: string, payload: Record<string, unknown>) => Promise<unknown>,
  runId?: string
) {
  const systemPrompt = `${CHAT_SYSTEM_PROMPT}

Current project context:
- Name: "${project.name}"
- Format: ${project.format} (${project.width}x${project.height}), ${project.durationInFrames / project.fps}s at ${project.fps} FPS
- Timeline clips: ${project.doc.clips.length}
- The project is authenticated and scoped to the signed-in user. Use the supplied tools for inspection, edits, voiceover/SFX, frame rendering, export, and probing. Pass projectId "${project.id}" whenever a tool accepts one.
- Before editing, call get_project and list_media, and call get_media for attached/relevant visual references. Call get_media_transcript for relevant audio or video. Never use the local intent parser in addition to tool calls.
- After timeline edits, inspect the automatic QA frames and checks. Fix reported issues using tools and render again, up to three QA iterations. A write after the third QA pass is rejected.
- Never say an edit, render, or export succeeded unless the corresponding tool result confirms it.

Respond in Indonesian. For a new video, return a concise JSON scene plan before describing the build.`

  const messages: AnthropicMessage[] = [
    ...history.slice(-6).map((m) => ({
      role: (m.role === "assistant" ? "assistant" : "user") as "assistant" | "user",
      content: m.content,
    })),
    { role: "user", content: message },
  ]

  const actions: ChatMessage["actions"] = []
  let latestReply = ""
  let latestQaProblems: string[] = []
  let qaIterations = 0
  let toolCalls = 0
  let qaNudgeSentForPass = 0

  for (let turn = 0; turn < MAX_CHAT_TURNS; turn++) {
    await onProgress?.("assistant_thinking", { turn: turn + 1 })
    const data = await callAnthropic(config, systemPrompt, messages, signal)
    const content = data.content ?? []
    const text = content.filter((block): block is Extract<AnthropicBlock, { type: "text" }> => block.type === "text").map((block) => block.text).join("\n")
    if (text) latestReply = text
    const toolUses = content.filter((block): block is Extract<AnthropicBlock, { type: "tool_use" }> => block.type === "tool_use")
    if (toolUses.length === 0 || data.stop_reason !== "tool_use") {
      if (latestQaProblems.length && qaIterations < MAX_QA_ITERATIONS && qaNudgeSentForPass < qaIterations && turn + 1 < MAX_CHAT_TURNS) {
        qaNudgeSentForPass = qaIterations
        messages.push({
          role: "user",
          content: `QA masih menemukan masalah berikut:\n${latestQaProblems.map((problem) => `- ${problem}`).join("\n")}\n\nJangan nyatakan selesai. Perbaiki masalah menggunakan tool lalu minta render_frames lagi.`,
        })
        continue
      }
      break
    }

    messages.push({ role: "assistant", content })
    const toolResults: AnthropicBlock[] = []
    let changedAfterLatestRender = false
    let hadMutation = false

    for (const toolUse of toolUses) {
      toolCalls++
      await onProgress?.("tool_start", {
        name: toolUse.name,
        title: chatToolTitle(toolUse.name),
        input: JSON.stringify(toolUse.input).slice(0, 1200),
      })
      let result
      if (toolCalls > MAX_TOOL_CALLS) {
        result = { content: [{ type: "text" as const, text: "Batas pemanggilan tool untuk satu pesan telah tercapai." }], isError: true }
      } else if (toolUse.name === "render_frames" && qaIterations >= MAX_QA_ITERATIONS) {
        result = { content: [{ type: "text" as const, text: "Batas tiga iterasi QA telah tercapai. Jangan membuat perubahan baru; laporkan masalah yang masih tersisa." }], isError: true }
      } else if (!isChatToolReadOnly(toolUse.name) && qaIterations >= MAX_QA_ITERATIONS) {
        result = { content: [{ type: "text" as const, text: "Perubahan ditolak karena batas tiga iterasi QA telah tercapai. Laporkan hasil parsial dan masalah yang tersisa." }], isError: true }
      } else if (isChatToolDestructive(toolUse.name)) {
        const approved = await waitForDestructiveApproval(runId, toolUse, onProgress, signal)
        result = approved
          ? await executeChatTool(toolUse.name, toolUse.input, userId, project.id)
          : {
              content: [{ type: "text" as const, text: "Pengguna tidak menyetujui tindakan destruktif ini. Jangan ulangi tindakan tersebut; lanjutkan tanpa perubahan ini." }],
              isError: true,
            }
      } else {
        result = await executeChatTool(toolUse.name, toolUse.input, userId, project.id)
      }
      toolResults.push({
        type: "tool_result",
        tool_use_id: toolUse.id,
        content: anthropicContentFromToolResult(result),
        ...(result.isError ? { is_error: true } : {}),
      })
      const description = result.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n")
        .slice(0, 800)
      const previews = toolUse.name === "render_frames" && !result.isError
        ? await persistToolFramePreviews(runId, result.content)
        : []
      await onProgress?.("tool_result", {
        name: toolUse.name,
        title: chatToolTitle(toolUse.name),
        isError: Boolean(result.isError),
        summary: description,
        previews,
      })
      actions.push({
        type: toolUse.name,
        title: chatToolTitle(toolUse.name),
        ...(description ? { description } : {}),
      })

      if (!isChatToolReadOnly(toolUse.name)) {
        hadMutation = true
        changedAfterLatestRender = true
      }
      if (toolUse.name === "render_frames" && !result.isError) {
        latestQaProblems = qaProblemsFromToolResult(result)
        qaIterations++
        changedAfterLatestRender = false
      } else if (toolUse.name === "render_frames") {
        latestQaProblems = [`render_frames failed: ${description || "unknown error"}`]
        qaIterations++
        changedAfterLatestRender = false
      }
    }

    if (hadMutation && changedAfterLatestRender && qaIterations < MAX_QA_ITERATIONS) {
      qaIterations++
      try {
        const qa = await renderChatQualityPass(userId, project.id, messagesToAssistantText(messages))
        latestQaProblems = qa.problems
        const previews = await persistToolFramePreviews(runId, qa.content)
        await onProgress?.("tool_result", {
          name: "render_frames",
          title: `Automatic QA ${qaIterations}/${MAX_QA_ITERATIONS}: ${qa.rendered} frame`,
          isError: false,
          summary: qa.problems.length ? qa.problems.join(" ") : "No structural or alignment issues detected.",
          previews,
        })
        actions.push({
          type: "render_frames",
          title: `Automatic QA ${qaIterations}/${MAX_QA_ITERATIONS}: ${qa.rendered} frame`,
          description: qa.problems.length ? qa.problems.join(" ") : "No structural or alignment issues detected.",
        })
        toolResults.push(...qa.content)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        latestQaProblems = [`Automatic render QA failed: ${reason}`]
        actions.push({
          type: "render_frames",
          title: `Automatic QA ${qaIterations}/${MAX_QA_ITERATIONS} failed`,
          description: reason,
        })
        toolResults.push({ type: "text", text: `Automatic render QA failed: ${reason}. Fix the render issue before claiming completion.` })
      }

    }

    if (toolResults.length) messages.push({ role: "user", content: toolResults })
  }

  if (!latestReply) latestReply = "Tool dijalankan; periksa action log untuk hasilnya."
  const reply =
    latestQaProblems.length > 0
      ? `Saya belum bisa menyatakan pekerjaan selesai karena QA masih menemukan masalah:\n${latestQaProblems.map((problem) => `- ${problem}`).join("\n")}\n\n${latestReply}`
      : latestReply

  return {
    reply,
    actions,
  }
}

async function persistToolFramePreviews(runId: string | undefined, blocks: unknown[]) {
  if (!runId) throw new Error("Missing chat run for frame previews.")

  const previews: Array<{ id: string; label: string }> = []
  let label = "Frame QA"
  for (const block of blocks) {
    if (!block || typeof block !== "object") continue
    const item = block as {
      type?: unknown
      text?: unknown
      data?: unknown
      mimeType?: unknown
      source?: { media_type?: unknown; data?: unknown } | null
    }
    if (item.type === "text" && typeof item.text === "string") {
      label = item.text.slice(0, 240)
      continue
    }
    if (item.type !== "image") continue

    const data = typeof item.data === "string" ? item.data : item.source?.data
    const mimeType = typeof item.mimeType === "string" ? item.mimeType : item.source?.media_type
    if (typeof data !== "string" || mimeType !== "image/jpeg") continue
    const id = await saveChatFramePreview(runId, data)
    previews.push({ id, label })
  }
  return previews
}

async function waitForDestructiveApproval(
  runId: string | undefined,
  toolUse: Extract<AnthropicBlock, { type: "tool_use" }>,
  onProgress: ((type: string, payload: Record<string, unknown>) => Promise<unknown>) | undefined,
  signal: AbortSignal
) {
  if (!runId) throw new Error("Missing chat run for destructive-action confirmation.")
  const confirmationId = crypto.randomUUID()
  await updateChatRun(runId, {
    state: "awaiting_confirmation",
    pendingConfirmationId: confirmationId,
    pendingAction: { name: toolUse.name, input: toolUse.input, title: chatToolTitle(toolUse.name) },
    confirmationDecision: null,
  })
  await appendChatEvent(runId, "confirmation_required", {
    confirmationId,
    name: toolUse.name,
    title: chatToolTitle(toolUse.name),
    summary: `Tindakan ini dapat menghapus atau mengubah konten secara permanen. Detail: ${JSON.stringify(toolUse.input).slice(0, 500)}`,
  })
  await onProgress?.("status", { state: "awaiting_confirmation" })

  const expiresAt = Date.now() + 240_000
  while (!signal.aborted && Date.now() < expiresAt) {
    const run = await getChatRun(runId)
    if (!run || run.pendingConfirmationId !== confirmationId) return false
    if (run.confirmationDecision) {
      const approved = run.confirmationDecision === "approved"
      await updateChatRun(runId, {
        state: "running",
        pendingConfirmationId: null,
        pendingAction: null,
        confirmationDecision: null,
      })
      await appendChatEvent(runId, "confirmation_result", {
        confirmationId,
        decision: approved ? "approved" : "rejected",
      })
      await onProgress?.("status", { state: "running" })
      return approved
    }
    await new Promise((resolve) => setTimeout(resolve, 750))
  }

  await updateChatRun(runId, {
    state: "running",
    pendingConfirmationId: null,
    pendingAction: null,
    confirmationDecision: null,
  })
  await appendChatEvent(runId, "confirmation_result", {
    confirmationId,
    decision: signal.aborted ? "cancelled" : "expired",
  })
  await onProgress?.("status", { state: "running" })
  return false
}

async function callAnthropic(config: NonNullable<ReturnType<typeof getAnthropicCompatibleConfig>>, system: string, messages: AnthropicMessage[], signal: AbortSignal) {
  const res = await fetch(config.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "anthropic-version": "2023-06-01",
      ...config.headers,
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 2048,
      system,
      tools: CHAT_TOOLS,
      messages,
    }),
    signal,
  })

  if (!res.ok) {
    throw new ChatProviderError(res.status)
  }
  return (await res.json()) as AnthropicResponse
}

function messagesToAssistantText(messages: AnthropicMessage[]) {
  return messages
    .filter((message): message is AnthropicMessage & { content: AnthropicBlock[] } => message.role === "assistant" && Array.isArray(message.content))
    .flatMap((message) => message.content)
    .filter((block): block is Extract<AnthropicBlock, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n")
}

function qaProblemsFromToolResult(result: Awaited<ReturnType<typeof executeChatTool>>) {
  const text = result.content.filter((block) => block.type === "text").map((block) => block.text).join("\n")
  const problems = text
    .split("\n")
    .filter((line) => /^\s*-\s+/.test(line) || /This frame failed to render:/.test(line))
    .map((line) => line.replace(/^\s*-\s+/, "").trim())
  if (text.includes("Checks found") && problems.length === 0) return ["render_frames reported structural issues."]
  return problems
}
