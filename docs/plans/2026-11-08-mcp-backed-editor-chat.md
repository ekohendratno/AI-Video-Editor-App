# Motion editor chat with shared MCP tools

- **Date:** 2026-11-08
- **Status:** approved implementation plan
- **Scope:** Add durable, multi-conversation chat to the editor. This plan extends [motion v1](./2026-10-16-motion-video-editor-v1.md) and supersedes only its “No built-in chat” exclusion; all other v1 decisions remain in force.

## 1. Goal and success criteria

Make the editor's chat work like an assistant operating Motion through its existing tools: users can ask Claude to inspect and edit the open project, see what the assistant is doing, and return to the same conversations later. Chat must call Motion's shared tool handlers directly; it must not connect back to the app's own MCP HTTP endpoint or require a separate MCP client.

Success means:

- A project can have multiple saved conversations, and users can create, switch, rename, and delete them.
- Messages and run events remain available after refresh and are deleted with their conversation or project.
- Claude calls use a server-side `ANTHROPIC_API_KEY`; no provider key is sent to or stored in the browser. Local mode remains available for supported simple commands.
- Tool calls are scoped to the signed-in user and the selected project, with explicit confirmation before destructive actions.
- Users can follow run progress, tool activity/results, render/QA frame previews, errors, and the final response. A reconnecting client can recover persisted events.
- The MCP endpoint for Claude Code continues to work independently and uses the same registered Motion tool definitions/handlers as chat.

## 2. Confirmed decisions

- Keep the existing Motion MCP server and its public connection flow; chat is an additional first-party client of Motion tools, not an MCP client connecting to `/api/mcp`.
- Reuse the shared `registerAgentTools` registrations and execute handlers in-process through the existing chat tool adapter.
- Store multiple conversations per project and persist their chat history until the user deletes it.
- Read Claude credentials from server environment configuration. Keep a Local engine for requests it supports; do not silently pretend Local can analyze media or replace general Claude tool use.
- Show run steps and results, including frame QA and a concise completion summary.
- Require user confirmation for destructive operations.
- Deleting a project also deletes its conversations and associated chat data.

## 3. Scope and user journeys

### In scope

1. On opening a project, load its conversations and the selected conversation's latest messages.
2. Create a conversation, select another, rename one, or delete one with confirmation.
3. Send text and existing project-media attachments; persist the user message before starting work.
4. Run either the configured Claude tool-calling flow or the explicitly selected Local engine.
5. Stream progress to the editor while writing an ordered, durable event log; restore messages and events after navigation or reload.
6. Pause destructive tool calls for approval, then execute only the approved call once.
7. Preserve per-project and per-user access checks on every API operation and tool execution.

### Out of scope

- Replacing or changing the `/api/mcp` protocol, Claude Code setup, or API-key authentication for MCP.
- Third-party MCP server connections, other LLM providers, team-shared conversations, or cross-project threads.
- Unlimited model context. Store conversation history without an automatic product retention limit, but load it in pages and send only a bounded, token-budgeted context to Claude.
- Automatically resuming an in-flight model/tool loop after a server process restart. Persist its state/events and report an interrupted run accurately; users can retry.
- Moving uploaded source media from ImageKit or changing video export storage.

## 4. Data model and ownership

Add Drizzle app tables, following the repository's existing project/user foreign-key and cascade conventions:

- `chat_conversation`: ID, `projectId`, `userId`, title, created/updated timestamps, and an optional last-activity timestamp/index. Every query must constrain both owner and project.
- `chat_message`: ID, `conversationId`, monotonically ordered sequence, role (`user` or `assistant`), content, optional JSON metadata for actions/attachment references/final summary, and created timestamp. Index by conversation and sequence; enforce safe retries/idempotency for user submissions.
- `chat_run` (or equivalent run record): ID, conversation and initiating user-message references, state (`queued`, `running`, `awaiting_confirmation`, `completed`, `failed`, `cancelled`, `interrupted`), timestamps, and a public-safe error summary. Never persist provider secrets.
- `chat_event`: run ID, ordered sequence/cursor, event type, bounded JSON payload, and created timestamp. Store status changes, assistant text/progress, tool start/result, confirmation request/decision, render/QA previews, and terminal state. Keep payloads free of credentials and avoid duplicating large media blobs; store frame references/URLs or compact tool output.

Conversation deletion cascades to messages, runs, and events. Project deletion must cascade through conversations, while the existing project deletion flow continues cleaning local exports as already specified. Attachment references point to media records already owned by the project; never copy arbitrary client-supplied media details into durable records.

**Database gate:** before generating a migration, confirm the active Drizzle dialect and deployed database from `drizzle.config.ts`, `db/index.ts`, and environment/deployment configuration. The v1 document describes Neon/Postgres, while the current schema code uses MySQL Drizzle types. Do not mix dialect-specific migration output or alter the database provider as part of this feature.

## 5. Server/API and orchestration

Use the existing session helpers, route conventions, Drizzle access layer, and `lib/api.ts` client-function pattern. Suggested project-scoped endpoints:

- `GET/POST /api/projects/[projectId]/conversations`: list (cursor-paginated) and create.
- `PATCH/DELETE /api/projects/[projectId]/conversations/[conversationId]`: rename or delete after owner/project verification.
- `GET/POST /api/projects/[projectId]/conversations/[conversationId]/messages`: page history or persist a user message and start a run.
- `GET /api/projects/[projectId]/conversations/[conversationId]/runs/[runId]/events`: stream events with a sequence cursor; support replay from durable storage after reconnect.
- `POST .../runs/[runId]/confirm`: approve/reject a pending destructive call.

Exact route grouping may follow existing conventions, but every endpoint must enforce session ownership, project ownership, and conversation-to-project consistency. Validate input with repository-standard schemas, bound page sizes/request payloads/event payloads, and return explicit errors rather than success-shaped fallbacks.

For progress, persist each event before publishing it to the live stream. Reuse the project's established event-bus/SSE pattern where practical; the database event cursor is the recovery source, not an in-memory-only notification. Serialize runs per conversation or reject a second concurrent run clearly. Use idempotency keys for message/run creation and one-time, expiring confirmation identifiers so retries cannot duplicate destructive operations.

Claude execution:

- Resolve `ANTHROPIC_AUTH_TOKEN` (Bearer) or `ANTHROPIC_API_KEY` (Anthropic `x-api-key`) on the server only. Support `ANTHROPIC_BASE_URL` and `ANTHROPIC_MODEL` for Anthropic-compatible gateways such as OpenRouter. Remove the browser-supplied API-key path and localStorage persistence. Never expose the key in responses, event payloads, client errors, or logs.
- If Claude is selected without a configured key, return a clear actionable configuration error; do not silently fall back to Local.
- Keep Local as an explicit mode, explain its capabilities/limitations, and return its actual tool/action outcomes.
- Bound model history and tool iterations; preserve the full stored history separately. Honor request cancellation and report cancelled/interrupted work distinctly.
- Surface provider/tool errors as failed events and a user-visible terminal state.

Tool execution:

- Derive provider tool definitions from the same registered tools used by the MCP server and execute them through `executeChatTool`; do not duplicate tool schemas or make an HTTP loopback call to `/api/mcp`.
- Pass the authenticated user ID and force the active project ID for project-scoped tools. Validate attachment IDs against the project's media records before adding them to model context.
- Add an explicit server-side destructive-action policy. Ordinary reversible edits can proceed; deletes, whole-timeline replacement, and any other irreversible/bulk operation require confirmation before the handler executes. Do not infer safety solely from model output or a client-supplied flag.
- Persist a pending confirmation event, show the operation and its impact, and execute only after an authorized user approves it. Reject stale, reused, unrelated, or unauthorized confirmations.
- Record tool name, safe display title, status, and bounded result summary. Render frames and QA artifacts as viewable chat events; do not claim success unless tool results confirm it.

## 6. Editor UI

- Keep chat in the existing left editor panel and preserve current Markdown rendering and file-attachment flow.
- Add a conversation switcher/list and create, rename, and delete controls; clearly indicate which conversation is active.
- Render persisted messages in sequence and page older history instead of loading an unbounded transcript.
- Display run status, progress, tool activity/results, confirmation prompts, render/QA frame previews, retryable failures, and the final assistant summary.
- Recover the selected conversation and missed events after refresh/reconnect. Show an honest interrupted state if a server restart prevents an active run from completing.
- Remove API-key entry/settings from the chat UI. Keep provider/mode selection only if the existing UX can clearly distinguish Claude from Local and expose configuration errors without implying Claude is available.
- Use existing loading, error, confirmation, and notification components; maintain keyboard and screen-reader access for the conversation and approval controls.

## 7. Implementation phases

1. **Verify foundations:** inspect the configured DB dialect and migrations, settle table naming/indexes, define request/event schemas, pagination limits, event types, and the destructive-action policy.
2. **Persisted data and API:** add schema/migrations and owner-scoped data access; implement conversation CRUD, paginated history, run/event persistence and replay, attachment validation, project-delete cascade, and API/client types.
3. **Chat execution:** refactor the current chat route/service around persisted runs; use server-only Claude configuration, Local mode, shared MCP tool definitions/handlers, progress events, error/QA events, concurrency/idempotency, and confirmation gating.
4. **Editor integration:** add conversation management, historical loading, run/event streaming and recovery, destructive approvals, frame previews, and terminal/retry states; remove client-side key handling.
5. **Verification:** run focused tests, typecheck/lint, migration checks, and authenticated browser QA across create/switch/reload/confirm/error/delete journeys.

## 8. Testing and definition of done

### Automated tests

- Schema and data access: project/user ownership, conversation-project consistency, ordering/cursors, message idempotency, cascading conversation/project deletion, and bounded event payload validation.
- API: unauthenticated access, cross-user and cross-project reads/writes, invalid IDs/payloads, pagination limits, attachment ownership, concurrent runs, and explicit Claude-key-missing response.
- Orchestration: shared tool definitions, project scoping, successful and failed tool calls, Local limitations, Claude/tool errors, max-iteration handling, event ordering, and no secret leakage.
- Confirmation: destructive handler is not called before approval; approval requires an authenticated owner, expires, is one-use, and cannot be replayed or substituted; rejection ends safely.
- Streaming/recovery: initial delivery, cursor replay after reconnect, refresh restoration, terminal errors, and stale active-run interruption.
- UI: conversation CRUD and switch, paged history, run status, confirmation controls, render-frame previews, and retryable failures.

Use mocked provider/tool boundaries in unit tests; do not make automated tests depend on a live Anthropic account or Trigger.dev deployment.

### Acceptance checklist

- [ ] A signed-in owner can create at least two conversations in a project and switch between them without mixing history.
- [ ] Refresh restores the selected conversation, messages, and all persisted events; older history is loadable in pages.
- [ ] Claude requests use only the server environment key, and no API key is present in browser storage, request bodies, or returned events.
- [ ] Missing Claude configuration and Local-mode limitations are explicit; no silent provider fallback occurs.
- [ ] Chat tool schemas and handlers match the MCP registration; calls are in-process, authenticated, and confined to the active project.
- [ ] Destructive operations wait for approval and execute at most once.
- [ ] Progress, tool errors/results, render/QA frames, and final summaries are visible and recoverable.
- [ ] Deleting a conversation removes its messages/runs/events; deleting a project removes all its conversations and chat data.
- [ ] Cross-owner access is denied; focused tests, typecheck, lint, and migration validation pass.

## 9. Assumptions and risks

- **Frame-preview storage:** QA JPEGs are stored outside MySQL under `storage/chat-previews/<run-id>/` by default; `MOTION_CHAT_PREVIEWS_DIR` can point to another local or shared persistent directory. The authenticated preview route is private and non-cacheable. Conversation/project deletion removes associated files. Deployments with multiple app instances or ephemeral filesystems must mount the same persistent directory for previews to remain available after reconnects/restarts.

- **Assumption:** the current chat UI's provider choice can remain Claude vs Local; the Anthropic key is configured in the app server environment and is not user-managed in this feature.
- **Assumption:** the current Next.js request-based chat execution can remain bounded to a server request initially. Persisted runs/events enable recovery of history and accurate interruption reporting, but not continuation after process restart. If uninterrupted long-running chat runs become a requirement, evaluate a durable worker separately.
- **Risk:** current code and the v1 plan disagree on the database dialect. Resolve this before creating migrations.
- **Risk:** long model/tool loops and render QA can exceed deployment request limits. Keep explicit iteration/time limits and report interruptions; do not claim background durability without implementing it.
- **Risk:** deleting a project while a chat run or Trigger.dev export is active may leave late writes or work operating on deleted state. Recheck project existence before each mutation/final write and ensure deletion prevents subsequent run updates; cancel worker work where the existing Trigger.dev APIs safely support it.
- **Risk:** persisted event payloads can grow rapidly. Paginate history, bound outputs, avoid storing binary frames in the event table, and define an operational cleanup/retention policy for oversized intermediate events without silently deleting user-visible conversation history.
