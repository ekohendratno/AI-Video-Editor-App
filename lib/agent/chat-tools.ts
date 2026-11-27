import "server-only"

import { McpServer, type CallToolResult, type ServerContext, type StandardSchemaWithJSON } from "@modelcontextprotocol/server"

import { registerAgentTools } from "@/lib/agent/tools"

type RegisteredChatTool = {
  name: string
  title: string
  description: string
  inputSchema: StandardSchemaWithJSON
  annotations: Record<string, unknown>
  handler: (...args: unknown[]) => unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isToolSchema(value: unknown): value is StandardSchemaWithJSON {
  if (!isRecord(value) || !isRecord(value["~standard"])) return false
  const standard = value["~standard"]
  if (!isRecord(standard) || typeof standard.validate !== "function" || !isRecord(standard.jsonSchema)) return false
  return typeof standard.jsonSchema.input === "function"
}

function isToolResult(value: unknown): value is CallToolResult {
  return isRecord(value) && Array.isArray(value.content)
}

function isHandler(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === "function"
}

function collectTools() {
  const tools = new Map<string, RegisteredChatTool>()
  const server = new McpServer({ name: "motion-chat", version: "1.0.0" })
  const recording = new Proxy(server, {
    get(target, key, receiver) {
      if (key !== "registerTool") return Reflect.get(target, key, receiver)
      return (name: string, ...args: unknown[]) => {
        const [config, callback] = args
        if (!isRecord(config) || !isToolSchema(config.inputSchema) || !isHandler(callback)) {
          throw new Error(`Chat tool "${name}" has an unsupported registration schema.`)
        }
        tools.set(name, {
          name,
          title: typeof config.title === "string" ? config.title : name,
          description: typeof config.description === "string" ? config.description : "",
          inputSchema: config.inputSchema,
          annotations: isRecord(config.annotations) ? config.annotations : {},
          handler: callback,
        })
        return Reflect.apply(Reflect.get(target, key, target), target, [name, ...args])
      }
    },
  })

  registerAgentTools(recording)
  return tools
}

const chatTools = collectTools()

export function anthropicToolDefinitions() {
  return [...chatTools.values()].map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema["~standard"].jsonSchema.input({ target: "draft-2020-12" }),
  }))
}

export function isChatToolReadOnly(name: string) {
  return chatTools.get(name)?.annotations.readOnlyHint === true
}

export function isChatToolDestructive(name: string) {
  return chatTools.get(name)?.annotations.destructiveHint === true
}

export function chatToolTitle(name: string) {
  return chatTools.get(name)?.title ?? name
}

export async function executeChatTool(name: string, input: unknown, userId: string, currentProjectId?: string): Promise<CallToolResult> {
  const tool = chatTools.get(name)
  if (!tool) return { content: [{ type: "text", text: `Unknown tool "${name}".` }], isError: true }

  let scopedInput = input
  const inputSchema = tool.inputSchema["~standard"].jsonSchema.input({ target: "draft-2020-12" })
  const properties = isRecord(inputSchema.properties) ? inputSchema.properties : {}
  if (currentProjectId && "projectId" in properties && isRecord(input)) {
    if (typeof input.projectId === "string" && input.projectId !== currentProjectId) {
      return {
        content: [{ type: "text", text: `This chat is scoped to project "${currentProjectId}". Use that projectId for this tool.` }],
        isError: true,
      }
    }
    scopedInput = { ...input, projectId: currentProjectId }
  }

  const validation = await tool.inputSchema["~standard"].validate(scopedInput)
  if (validation.issues !== undefined) {
    const errors = validation.issues.map((issue) => issue.message).join("; ")
    return { content: [{ type: "text", text: `Invalid input for ${name}: ${errors}` }], isError: true }
  }

  const context = {
    http: { authInfo: { extra: { userId } } },
  } as unknown as ServerContext
  const result = await Reflect.apply(tool.handler, undefined, [validation.value, context])
  if (!isToolResult(result)) {
    throw new Error(`Chat tool "${name}" returned an invalid result.`)
  }
  return result
}

export function anthropicContentFromToolResult(result: CallToolResult) {
  return result.content.map((block) => {
    if (block.type === "text") return { type: "text" as const, text: block.text }
    if (block.type === "image") {
      return {
        type: "image" as const,
        source: { type: "base64" as const, media_type: block.mimeType, data: block.data },
      }
    }
    return { type: "text" as const, text: JSON.stringify(block) }
  })
}
