#!/usr/bin/env node
/**
 * Stdio-to-HTTP MCP Bridge for Motion Video Editor
 * 
 * Allows any AI client that only supports Stdio-based MCP servers
 * (Cursor, Claude Desktop, Windsurf, Codex, Antigravity Stdio)
 * to interact with the Motion MCP HTTP endpoint (http://localhost:3000/api/mcp).
 */

import readline from "node:readline"

const MCP_URL = process.env.MOTION_MCP_URL || "http://localhost:3000/api/mcp"
const MCP_TOKEN = process.env.MOTION_MCP_TOKEN || "local"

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
    const res = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "Authorization": `Bearer ${MCP_TOKEN}`,
      },
      body: JSON.stringify(jsonRpc),
    })

    const text = await res.text()
    if (text) {
      // Jika respons berbentuk SSE (event: message \n data: {...}), ekstrak JSON-nya
      const lines = text.split("\n")
      let sent = false
      for (const line of lines) {
        if (line.startsWith("data:")) {
          const jsonStr = line.slice(5).trim()
          if (jsonStr) {
            process.stdout.write(jsonStr + "\n")
            sent = true
          }
        }
      }
      if (!sent && text.trim().startsWith("{")) {
        process.stdout.write(text.trim() + "\n")
      }
    }
  } catch (err) {
    const errorResponse = {
      jsonrpc: "2.0",
      id: jsonRpc.id ?? null,
      error: {
        code: -32603,
        message: `Motion MCP Bridge Error: Server at ${MCP_URL} is unreachable. Ensure the Motion editor is running (npm run dev). ${err.message}`,
      },
    }
    process.stdout.write(JSON.stringify(errorResponse) + "\n")
  }
})
