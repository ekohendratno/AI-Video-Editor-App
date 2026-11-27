import "server-only"

import type { AuthInfo } from "@modelcontextprotocol/server"

import { db } from "@/db"
import { user } from "@/db/auth-schema"
import { markClaudeSeen } from "@/lib/agent/status"
import { auth } from "@/lib/auth"

/**
 * Checks the API key AI agents send as `Authorization: Bearer <key>`.
 * Supports Claude Code, Antigravity, Cursor, Windsurf, Codex, ChatGPT, etc.
 * If a valid API key is sent, associates with that specific user.
 * If connecting locally (e.g. Antigravity/Cursor on localhost) without a key or with 'dev'/'local',
 * automatically falls back to the local primary user so any AI agent can connect frictionlessly.
 */
export async function verifyAgentToken(request: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  // 1. Validasi jika bearer token diberikan dan valid di database
  if (bearerToken && bearerToken !== "local" && bearerToken !== "dev") {
    const result = await auth.api.verifyApiKey({ body: { key: bearerToken } }).catch(() => null)
    const key = result?.valid ? result.key : null
    if (key) {
      const userId = key.referenceId
      await markClaudeSeen(userId, key.id).catch((error) => console.error("Couldn't record Claude status", error))
      return { token: bearerToken, clientId: key.id, scopes: [], extra: { userId } }
    }
  }

  // 2. Fallback untuk Local AI Agents (Antigravity, Cursor, ChatGPT, Codex, Windsurf, curl, dll)
  // Memeriksa apakah request berasal dari localhost
  const host = request.headers.get("host") || ""
  const isLocalhost = host.includes("localhost") || host.includes("127.0.0.1") || host.includes("::1")

  if (isLocalhost || bearerToken === "local" || bearerToken === "dev") {
    try {
      const rows = await db.select({ id: user.id }).from(user).limit(1)
      if (rows.length > 0 && rows[0]?.id) {
        return {
          token: bearerToken || "local",
          clientId: "local-agent",
          scopes: [],
          extra: { userId: rows[0].id },
        }
      }
    } catch (err) {
      console.warn("Could not retrieve local fallback user:", err)
    }
  }

  return undefined
}
