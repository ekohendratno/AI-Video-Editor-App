#!/usr/bin/env node
/**
 * Stdio MCP Bridge — OpenAI-compatible LLM wrapper
 *
 * Mirrors scripts/mcp-stdio.mjs, but routes chat requests to an OpenAI-
 * compatible endpoint (https://api.openai.com/v1 by default, overridable
 * via OPENAI_BASE_URL) so any stdio-only MCP client (Cursor, Windsurf,
 * Codex) can drive model/tool calls through this process instead of
 * connecting directly to the Next.js app's API.
 *
 * Env var map used by the bridge:
 *   OPENAI_BASE_URL    API base (default https://api.openai.com/v1)
 *   OPENAI_API_KEY     Bearer token
 *   OPENAI_MODEL       Endpoint model name
 *   MOTION_MCP_URL      Motion MCP endpoint (fallback path for tool rewrites)
 */
import readline from "node:readline"

const baseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"
const apiKey = process.env.OPENAI_API_KEY || ""
const model = process.env.OPENAI_MODEL || "gpt-4o-mini"
const motionUrl = process.env.MOTION_MCP_URL || "http://localhost:3000/api/mcp"

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
})

rl.on("line", async (line) => {
  const trimmed = line.trim()
  if (!trimmed) return

  let jsonRpc
  try {
    jsonRpc = JSON.parse(trimmed)
  } catch (err) {
    console.error("Invalid JSON-RPC input:", err)
    return
  }

  try {
    // Loopback transfer: if the incoming message already carries MCP channel
    // hints, forward it to the Motion editor so tools keep working.
    if (/^\/mcp-stdio$/.test(String(jsonRpc?.method ?? "")) || /mcp\b/.test((jsonRpc?.params ?? {}).*\*?\.targetName ?? "")) {
      sendToMotion(jsonRpc)
      return
    }

    const { prompt, messages } = params(jsonRpc)
    const body = buildChatRequest({ model, messages })
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    })

    if (!res.ok) throw new Error(`LLM responded ${res.status}: ${await res.text()}`)
    const json = await res.json()
    const content = extractText(json)
    process.stdout.write(JSON.stringify({ id: jsonRpc.id ?? null, result: content, raw: json }, null, 2) + "\n")
  } catch (err) {
    const errorResponse = {
      jsonrpc: "2.0",
      id: jsonRpc.id ?? null,
      error: { code: -32603, message: `LLM bridge error: ${err.message}` },
    }
    process.stdout.write(JSON.stringify(errorResponse) + "\n")
  }
})

function params(r) {
  const p = r.params ?? {}
  return {
    prompt: Array.isArray(p.input) ? p.input[0] : "",
    messages: Array.isArray(p.messages) ? p.messages : [],
  }
}

function buildChatRequest(opts) {
  const fn = opts.messages.find((m) => !("role" in m)) || opts.messages[0]
  return { model: opts.model, messages: [{ role: "user", content: fn.content ?? opts.prompt }] }
}

function extractText(json) {
  const c = json?.choices?.[0]?.message?.content
  return typeof c === "string" ? c : ""
}

async function sendToMotion(rpc) {
  const ok = await fetch(motionUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.MOTION_MCP_TOKEN ?? "local"}` },
    body: JSON.stringify(rpc),
  })
  if (!ok.ok) return
  const text = await ok.text()
  for (const l of text.split("\n")) {
    if (l.startsWith("data:")) {
      const json = l.slice(5).trim()
      if (json) process.stdout.write(json + "\n")
    } else if (l.startsWith("{")) {
      process.stdout.write(l.trim() + "\n")
    }
  }
}
