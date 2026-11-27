import "server-only"

import { and, desc, eq, gt, inArray, isNull, lt } from "drizzle-orm"

import { chatConversation, chatEvent, chatMessage, chatRun, project } from "@/db/app-schema"
import { db } from "@/db"

export type ChatRunState =
  | "queued"
  | "running"
  | "awaiting_confirmation"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"

export type ChatProvider = "local" | "anthropic"

export class ActiveChatRunError extends Error {
  constructor() {
    super("Percakapan ini sedang diproses. Tunggu hingga selesai sebelum mengirim pesan lain.")
    this.name = "ActiveChatRunError"
  }
}

export async function listChatConversations(userId: string, projectId: string, limit = 50) {
  return db
    .select({
      id: chatConversation.id,
      title: chatConversation.title,
      createdAt: chatConversation.createdAt,
      updatedAt: chatConversation.updatedAt,
    })
    .from(chatConversation)
    .where(and(eq(chatConversation.userId, userId), eq(chatConversation.projectId, projectId)))
    .orderBy(desc(chatConversation.updatedAt))
    .limit(limit)
}

export async function createChatConversation(userId: string, projectId: string, title = "Percakapan baru") {
  const id = crypto.randomUUID()
  await db.insert(chatConversation).values({ id, userId, projectId, title })
  const [conversation] = await db.select().from(chatConversation).where(eq(chatConversation.id, id)).limit(1)
  if (!conversation) throw new Error("Percakapan gagal dibuat.")
  return conversation
}

export async function getOwnedChatConversation(userId: string, projectId: string, conversationId: string) {
  const [conversation] = await db
    .select()
    .from(chatConversation)
    .where(
      and(
        eq(chatConversation.id, conversationId),
        eq(chatConversation.projectId, projectId),
        eq(chatConversation.userId, userId)
      )
    )
    .limit(1)
  return conversation ?? null
}

export async function renameChatConversation(userId: string, projectId: string, conversationId: string, title: string) {
  const result = await db
    .update(chatConversation)
    .set({ title })
    .where(
      and(
        eq(chatConversation.id, conversationId),
        eq(chatConversation.projectId, projectId),
        eq(chatConversation.userId, userId)
      )
    )
  return Number(result[0].affectedRows) > 0
}

export async function deleteChatConversation(userId: string, projectId: string, conversationId: string) {
  return db.transaction(async (tx) => {
    const [conversation] = await tx
      .select({ id: chatConversation.id })
      .from(chatConversation)
      .where(
        and(
          eq(chatConversation.id, conversationId),
          eq(chatConversation.projectId, projectId),
          eq(chatConversation.userId, userId)
        )
      )
      .limit(1)
      .for("update")
    if (!conversation) return { status: "not-found" as const }

    const [activeRun] = await tx
      .select({ id: chatRun.id })
      .from(chatRun)
      .where(
        and(
          eq(chatRun.conversationId, conversationId),
          inArray(chatRun.state, ["queued", "running", "awaiting_confirmation"])
        )
      )
      .limit(1)
    if (activeRun) return { status: "active" as const }

    const runs = await tx.select({ id: chatRun.id }).from(chatRun).where(eq(chatRun.conversationId, conversationId))
    await tx.delete(chatConversation).where(eq(chatConversation.id, conversationId))
    return { status: "deleted" as const, runIds: runs.map((run) => run.id) }
  })
}

export async function listChatMessages(conversationId: string, beforeSequence?: number, limit = 50) {
  const rows = await db
    .select()
    .from(chatMessage)
    .where(
      beforeSequence === undefined
        ? eq(chatMessage.conversationId, conversationId)
        : and(eq(chatMessage.conversationId, conversationId), lt(chatMessage.sequence, beforeSequence))
    )
    .orderBy(desc(chatMessage.sequence))
    .limit(limit)
  return rows.reverse()
}

export async function appendChatMessage(input: {
  conversationId: string
  requestId?: string
  role: "user" | "assistant"
  content: string
  metadata?: Record<string, unknown>
}) {
  if (input.requestId) {
    const [existing] = await db
      .select()
      .from(chatMessage)
      .where(and(eq(chatMessage.conversationId, input.conversationId), eq(chatMessage.requestId, input.requestId)))
      .limit(1)
    if (existing) return existing
  }

  return db.transaction(async (tx) => {
    const [conversation] = await tx
      .select({ nextSequence: chatConversation.nextMessageSequence })
      .from(chatConversation)
      .where(eq(chatConversation.id, input.conversationId))
      .limit(1)
      .for("update")
    if (!conversation) throw new Error("Percakapan tidak ditemukan.")

    const id = crypto.randomUUID()
    const sequence = conversation.nextSequence
    await tx
      .update(chatConversation)
      .set({ nextMessageSequence: sequence + 1 })
      .where(eq(chatConversation.id, input.conversationId))
    await tx.insert(chatMessage).values({
      id,
      conversationId: input.conversationId,
      sequence,
      requestId: input.requestId,
      role: input.role,
      content: input.content,
      metadata: input.metadata ?? null,
    })
    const [message] = await tx.select().from(chatMessage).where(eq(chatMessage.id, id)).limit(1)
    if (!message) throw new Error("Pesan chat gagal disimpan.")
    return message
  })
}

export async function createUserMessageAndChatRun(input: {
  userId: string
  projectId: string
  conversationId: string
  requestId: string
  provider: ChatProvider
  content: string
  metadata?: Record<string, unknown>
}) {
  return db.transaction(async (tx) => {
    const [ownedProject] = await tx
      .select({ id: project.id })
      .from(project)
      .where(and(eq(project.id, input.projectId), eq(project.userId, input.userId)))
      .limit(1)
      .for("update")
    if (!ownedProject) throw new Error("Project not found.")

    const [conversation] = await tx
      .select({ nextSequence: chatConversation.nextMessageSequence })
      .from(chatConversation)
      .where(
        and(
          eq(chatConversation.id, input.conversationId),
          eq(chatConversation.projectId, input.projectId),
          eq(chatConversation.userId, input.userId)
        )
      )
      .limit(1)
      .for("update")
    if (!conversation) throw new Error("Percakapan tidak ditemukan.")

    const [existingMessage] = await tx
      .select()
      .from(chatMessage)
      .where(and(eq(chatMessage.conversationId, input.conversationId), eq(chatMessage.requestId, input.requestId)))
      .limit(1)
    if (existingMessage) {
      const [existingRun] = await tx.select().from(chatRun).where(eq(chatRun.userMessageId, existingMessage.id)).limit(1)
      if (!existingRun) throw new Error("Pesan tersimpan tanpa chat run terkait.")
      return { message: existingMessage, run: existingRun, created: false }
    }

    const [activeRun] = await tx
      .select({ id: chatRun.id })
      .from(chatRun)
      .where(
        and(
          eq(chatRun.conversationId, input.conversationId),
          inArray(chatRun.state, ["queued", "running", "awaiting_confirmation"])
        )
      )
      .limit(1)
    if (activeRun) throw new ActiveChatRunError()

    const messageId = crypto.randomUUID()
    const runId = crypto.randomUUID()
    const messageSequence = conversation.nextSequence
    await tx
      .update(chatConversation)
      .set({ nextMessageSequence: messageSequence + 1 })
      .where(eq(chatConversation.id, input.conversationId))
    await tx.insert(chatMessage).values({
      id: messageId,
      conversationId: input.conversationId,
      sequence: messageSequence,
      requestId: input.requestId,
      role: "user",
      content: input.content,
      metadata: input.metadata ?? null,
    })
    await tx.insert(chatRun).values({
      id: runId,
      conversationId: input.conversationId,
      userMessageId: messageId,
      provider: input.provider,
      state: "queued",
      nextEventSequence: 2,
    })
    await tx.insert(chatEvent).values({
      runId,
      sequence: 1,
      type: "status",
      payload: { state: "queued" },
    })
    const [message] = await tx.select().from(chatMessage).where(eq(chatMessage.id, messageId)).limit(1)
    const [run] = await tx.select().from(chatRun).where(eq(chatRun.id, runId)).limit(1)
    if (!message || !run) throw new Error("Pesan atau chat run gagal dibuat.")
    return { message, run, created: true }
  })
}

export async function getLatestChatRun(conversationId: string) {
  const [run] = await db
    .select()
    .from(chatRun)
    .where(eq(chatRun.conversationId, conversationId))
    .orderBy(desc(chatRun.createdAt))
    .limit(1)
  return run ?? null
}

export async function markStaleChatRunInterrupted(runId: string, staleBefore: Date) {
  const result = await db
    .update(chatRun)
    .set({ state: "interrupted", error: "Run berhenti sebelum menyelesaikan respons.", finishedAt: new Date() })
    .where(
      and(
        eq(chatRun.id, runId),
        inArray(chatRun.state, ["queued", "running", "awaiting_confirmation"]),
        lt(chatRun.updatedAt, staleBefore)
      )
    )
  return Number(result[0].affectedRows) > 0
}

export async function getChatMessage(messageId: string) {
  const [message] = await db.select().from(chatMessage).where(eq(chatMessage.id, messageId)).limit(1)
  return message ?? null
}

export async function getOwnedChatRun(userId: string, projectId: string, runId: string) {
  const [run] = await db
    .select({ run: chatRun })
    .from(chatRun)
    .innerJoin(chatConversation, eq(chatRun.conversationId, chatConversation.id))
    .where(
      and(
        eq(chatRun.id, runId),
        eq(chatConversation.userId, userId),
        eq(chatConversation.projectId, projectId)
      )
    )
    .limit(1)
  return run?.run ?? null
}

export async function getChatRun(runId: string) {
  const [run] = await db.select().from(chatRun).where(eq(chatRun.id, runId)).limit(1)
  return run ?? null
}

export async function setChatConfirmationDecision(runId: string, confirmationId: string, decision: "approved" | "rejected") {
  return db.transaction(async (tx) => {
    const [run] = await tx
      .select({ nextSequence: chatRun.nextEventSequence })
      .from(chatRun)
      .where(
        and(
          eq(chatRun.id, runId),
          eq(chatRun.state, "awaiting_confirmation"),
          eq(chatRun.pendingConfirmationId, confirmationId),
          isNull(chatRun.confirmationDecision)
        )
      )
      .limit(1)
      .for("update")
    if (!run) return false

    const sequence = run.nextSequence
    await tx
      .update(chatRun)
      .set({ confirmationDecision: decision, nextEventSequence: sequence + 1 })
      .where(eq(chatRun.id, runId))
    await tx.insert(chatEvent).values({
      runId,
      sequence,
      type: "confirmation_decision",
      payload: { confirmationId, decision },
    })
    return true
  })
}

export async function updateChatRun(runId: string, values: Partial<typeof chatRun.$inferInsert>) {
  await db.update(chatRun).set(values).where(eq(chatRun.id, runId))
}

export async function claimQueuedChatRun(runId: string) {
  const result = await db
    .update(chatRun)
    .set({ state: "running" })
    .where(and(eq(chatRun.id, runId), eq(chatRun.state, "queued")))
  return Number(result[0].affectedRows) > 0
}

export async function listChatEvents(runId: string, afterSequence: number, limit = 100) {
  return db
    .select()
    .from(chatEvent)
    .where(and(eq(chatEvent.runId, runId), gt(chatEvent.sequence, afterSequence)))
    .orderBy(chatEvent.sequence)
    .limit(limit)
}

export async function appendChatEvent(runId: string, type: string, payload: Record<string, unknown>) {
  return db.transaction(async (tx) => {
    const [run] = await tx
      .select({ nextSequence: chatRun.nextEventSequence })
      .from(chatRun)
      .where(eq(chatRun.id, runId))
      .limit(1)
      .for("update")
    if (!run) throw new Error("Chat run tidak ditemukan.")

    const sequence = run.nextSequence
    await tx.update(chatRun).set({ nextEventSequence: sequence + 1 }).where(eq(chatRun.id, runId))
    const [event] = await tx
      .insert(chatEvent)
      .values({ runId, sequence, type, payload })
      .$returningId()
    return { ...event, runId, sequence, type, payload }
  })
}
