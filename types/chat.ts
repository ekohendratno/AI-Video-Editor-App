import type { MediaKind } from "@/types/project"

export type ChatProvider = "local" | "anthropic"
export type ChatRunState =
  | "queued"
  | "running"
  | "awaiting_confirmation"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"

export interface ChatConversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

export interface ChatAttachment {
  id: string
  name: string
  kind: MediaKind
}

export interface ChatMessage {
  id: string
  sequence: number
  role: "user" | "assistant"
  content: string
  metadata: { attachments?: ChatAttachment[]; actions?: Array<{ type: string; title: string; description?: string }> } | null
  createdAt: string
}

export interface ChatRun {
  id: string
  conversationId: string
  userMessageId: string
  state: ChatRunState
  provider: ChatProvider
  error: string | null
  createdAt: string
  updatedAt: string
  finishedAt: string | null
  pendingConfirmationId?: string | null
  pendingAction?: Record<string, unknown> | null
}

export interface ChatRunEvent {
  sequence: number
  type: string
  payload: Record<string, unknown>
  createdAt?: string
}
