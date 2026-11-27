import {
  bigint,
  double,
  float,
  index,
  int,
  json,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core"

import type { ElementCategory, ElementLayout } from "@/lib/elements/types"
import type { ExportStatus } from "@/lib/export/types"
import type { ParamDef } from "@/lib/project/schema"
import type { Transcript } from "@/lib/transcript"
import type { MediaKind, ProjectDoc, ProjectFormat } from "@/types/project"

import { user } from "./auth-schema"

// App tables. auth-schema.ts is for Better Auth; keep app tables here.

export const project = mysqlTable(
  "project",
  {
    id: varchar("id", { length: 191 })
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: varchar("user_id", { length: 191 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    format: varchar("format", { length: 32 }).$type<ProjectFormat>().notNull(),
    width: int("width").notNull(),
    height: int("height").notNull(),
    fps: int("fps").notNull().default(30),
    durationInFrames: int("duration_in_frames").notNull(),
    doc: json("doc").$type<ProjectDoc>().notNull(),
    version: int("version").notNull().default(0),
    thumbnailUrl: text("thumbnail_url"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [index("project_userId_updatedAt_idx").on(table.userId, table.updatedAt)]
)

/** Files uploaded to ImageKit for a project. */
export const media = mysqlTable(
  "media",
  {
    id: varchar("id", { length: 191 })
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: varchar("project_id", { length: 191 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 191 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 32 }).$type<MediaKind>().notNull(),
    name: text("name").notNull(),
    mime: varchar("mime", { length: 128 }).notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    imagekitFileId: text("imagekit_file_id").notNull(),
    filePath: text("file_path").notNull(),
    url: text("url").notNull(),
    thumbnailUrl: text("thumbnail_url"),
    width: int("width"),
    height: int("height"),
    durationSec: double("duration_sec"),
    /** Videos: ~12 frames with timestamps in one image (made in the browser on upload), so Claude can see what's in it. */
    contactSheetUrl: text("contact_sheet_url"),
    /** What's said in it (ImageKit AI transcription, or the user's .srt/.vtt/pasted text), for Claude. */
    transcript: json("transcript").$type<Transcript>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("media_projectId_createdAt_idx").on(table.projectId, table.createdAt)]
)

/** "Mine" elements: code clips the user or Claude saved for reuse. Built-ins live in lib/elements/builtin. */
export const element = mysqlTable(
  "element",
  {
    id: varchar("id", { length: 191 })
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: varchar("user_id", { length: 191 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: varchar("category", { length: 64 }).$type<ElementCategory>().notNull(),
    /** Where the box goes when it's added (not in the plan's table; needed to place it like the built-ins). */
    layout: varchar("layout", { length: 64 }).$type<ElementLayout>().notNull().default("callout"),
    code: text("code").notNull(),
    paramSchema: json("param_schema").$type<ParamDef[]>().notNull(),
    defaultParams: json("default_params").$type<Record<string, unknown>>().notNull(),
    fonts: json("fonts").$type<string[]>().notNull(),
    defaultDurationInFrames: int("default_duration_in_frames").notNull(),
    createdBy: varchar("created_by", { length: 32 }).$type<"user" | "claude">().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [index("element_userId_updatedAt_idx").on(table.userId, table.updatedAt)]
)

/** When Claude Code last reached the MCP endpoint for a user (updated on every MCP request). */
export const claudeStatus = mysqlTable("claude_status", {
  userId: varchar("user_id", { length: 191 })
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  lastSeenAt: timestamp("last_seen_at").notNull(),
  /** The API key that last reached the MCP endpoint, so Disconnect revokes that one and no other. */
  keyId: text("key_id"),
})

/** A rendered MP4 of a project (see the plan, §9). The render runs as a Trigger.dev task. */
export const videoExport = mysqlTable(
  "export",
  {
    id: varchar("id", { length: 191 })
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: varchar("project_id", { length: 191 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 191 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 32 }).$type<ExportStatus>().notNull().default("queued"),
    /** 0–1 while rendering. */
    progress: float("progress").notNull().default(0),
    triggerRunId: text("trigger_run_id"),
    mp4Url: text("mp4_url"),
    imagekitFileId: text("imagekit_file_id"),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
  },
  (table) => [index("export_projectId_createdAt_idx").on(table.projectId, table.createdAt)]
)

/** What the user has open in the editor, so Claude can resolve "this" (see the plan, §8). */
export const editorState = mysqlTable("editor_state", {
  userId: varchar("user_id", { length: 191 })
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  projectId: varchar("project_id", { length: 191 }).references(() => project.id, { onDelete: "set null" }),
  selectedClipId: text("selected_clip_id"),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .onUpdateNow()
    .notNull(),
})

export const chatConversation = mysqlTable(
  "chat_conversation",
  {
    id: varchar("id", { length: 191 })
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    projectId: varchar("project_id", { length: 191 })
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 191 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 191 }).notNull().default("Percakapan baru"),
    nextMessageSequence: int("next_message_sequence").notNull().default(1),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("chat_conversation_project_user_updated_idx").on(table.projectId, table.userId, table.updatedAt),
  ]
)

export const chatMessage = mysqlTable(
  "chat_message",
  {
    id: varchar("id", { length: 191 })
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    conversationId: varchar("conversation_id", { length: 191 })
      .notNull()
      .references(() => chatConversation.id, { onDelete: "cascade" }),
    sequence: int("sequence").notNull(),
    requestId: varchar("request_id", { length: 191 }),
    role: varchar("role", { length: 16 }).$type<"user" | "assistant">().notNull(),
    content: text("content").notNull(),
    metadata: json("metadata").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("chat_message_conversation_sequence_idx").on(table.conversationId, table.sequence),
    uniqueIndex("chat_message_conversation_request_idx").on(table.conversationId, table.requestId),
  ]
)

export const chatRun = mysqlTable(
  "chat_run",
  {
    id: varchar("id", { length: 191 })
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    conversationId: varchar("conversation_id", { length: 191 })
      .notNull()
      .references(() => chatConversation.id, { onDelete: "cascade" }),
    userMessageId: varchar("user_message_id", { length: 191 })
      .notNull()
      .references(() => chatMessage.id, { onDelete: "cascade" }),
    state: varchar("state", { length: 32 })
      .$type<"queued" | "running" | "awaiting_confirmation" | "completed" | "failed" | "cancelled" | "interrupted">()
      .notNull()
      .default("queued"),
    provider: varchar("provider", { length: 16 }).$type<"local" | "anthropic">().notNull(),
    pendingConfirmationId: varchar("pending_confirmation_id", { length: 191 }),
    pendingAction: json("pending_action").$type<Record<string, unknown> | null>(),
    confirmationDecision: varchar("confirmation_decision", { length: 16 }).$type<"approved" | "rejected" | null>(),
    nextEventSequence: int("next_event_sequence").notNull().default(1),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .onUpdateNow()
      .notNull(),
    finishedAt: timestamp("finished_at"),
  },
  (table) => [
    index("chat_run_conversation_created_idx").on(table.conversationId, table.createdAt),
    uniqueIndex("chat_run_user_message_idx").on(table.userMessageId),
  ]
)

export const chatEvent = mysqlTable(
  "chat_event",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    runId: varchar("run_id", { length: 191 })
      .notNull()
      .references(() => chatRun.id, { onDelete: "cascade" }),
    sequence: int("sequence").notNull(),
    type: varchar("type", { length: 48 }).notNull(),
    payload: json("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("chat_event_run_sequence_idx").on(table.runId, table.sequence),
    uniqueIndex("chat_event_run_sequence_unique").on(table.runId, table.sequence),
  ]
)
