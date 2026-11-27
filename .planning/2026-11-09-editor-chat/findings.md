# Findings

- The approved feature plan is `docs/plans/2026-11-08-mcp-backed-editor-chat.md`.
- The existing chat UI is in `components/editor/chat/chat-panel.tsx`; it stores provider choice and Anthropic API key in browser localStorage and sends the key in POST body.
- Existing `/api/agent/chat` authenticates a session, validates media attachments against the project, uses direct shared MCP tools for Claude, and has a Local parser.
- `lib/agent/chat-tools.ts` derives tool schemas and handlers from `registerAgentTools`; calls can execute in-process.
- Active DB is MySQL: `drizzle.config.ts` uses `dialect: "mysql"`, `db/index.ts` uses `drizzle-orm/mysql2`, `mysql2`, and `.env.local` identifies a MySQL URL. Existing migrations are sequential `0000`–`0009`.
- User confirmed MySQL is the official target. Existing PostgreSQL migrations and journal remain untouched; new chat migration must be additive MySQL-only and must not be presented as a migration of the old history.
- Read the installed Next 16 route-handler docs at `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/route.md`; dynamic route params are Promises, and the repository's `RouteContext` pattern is current.
- Existing project SSE is `app/api/projects/[id]/events/route.ts`; its current event bus is ephemeral (memory or Redis), so durable chat event replay needs DB-backed cursors.
- Implemented initial durable chat schema with conversation/message/run/event tables; request/run creation and event sequencing are transactional with row locks.
- Added owner/project scoped APIs for conversation CRUD, paged messages, run creation, persisted SSE event replay, and one-time confirmation decisions.
- Updated project deletion to block active chat runs inside a transaction, and serialize against new chat run creation with a project-row lock.
- Frontend now uses server-side Claude config, clears the legacy API key in localStorage, supports Local/Claude mode selection, multi-conversation actions, paged history, and SSE progress/confirmation UI.
- Remaining acceptance gap to resolve: render tool previews are base64 in MCP tool results; current event persistence only stores compact summaries, so UI cannot yet show QA frame previews. Persist local files + authenticated route (or explicitly adjust plan) rather than store base64 blobs in DB.
- Worktree is already extensively modified. Do not revert or reformat unrelated changes.
- QA frames now persist as JPEG files under `storage/chat-previews/<runId>/`, with bounded 8 MB files and UUID-only paths; durable events store only preview IDs/labels, rendered through an authenticated owner/project-scoped route.
- Conversation and project deletion remove associated local previews; cleanup failures are logged and surfaced as warnings.
- Errors and missing server Claude configuration now persist an assistant error message plus terminal event/state, rather than leaving a queued run behind.
- Focused chat-quality tests passed; the chat-tools suite timed out during module import at the 30-second beforeAll timeout. Retry with a longer hook timeout or isolate the import cause.
