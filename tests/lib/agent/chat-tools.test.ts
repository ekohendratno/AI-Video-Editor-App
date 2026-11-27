import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

describe("chat tool bridge", () => {
  let anthropicToolDefinitions: typeof import("@/lib/agent/chat-tools").anthropicToolDefinitions
  let executeChatTool: typeof import("@/lib/agent/chat-tools").executeChatTool

  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", "mysql://motion-test:motion-test@127.0.0.1:3306/motion_test")
    const bridge = await import("@/lib/agent/chat-tools")
    anthropicToolDefinitions = bridge.anthropicToolDefinitions
    executeChatTool = bridge.executeChatTool
  }, 120_000)

  afterAll(() => vi.unstubAllEnvs())

  it("exports the registered MCP inspection, editing, render, and export schemas", () => {
    const tools = anthropicToolDefinitions()
    const names = new Set(tools.map((tool) => tool.name))
    expect(names).toContain("get_project")
    expect(names).toContain("list_media")
    expect(names).toContain("get_media_transcript")
    expect(names).toContain("add_clip")
    expect(names).toContain("sync_scenes_to_transcript")
    expect(names).toContain("render_frames")
    expect(names).toContain("export_video")
    expect(names).toContain("probe_export")
    expect(tools.find((tool) => tool.name === "add_clip")?.input_schema.type).toBe("object")
  })

  it("validates tool inputs before invoking handlers", async () => {
    const result = await executeChatTool("add_clip", {}, "test-user")
    expect(result.isError).toBe(true)
    expect(result.content).toContainEqual(
      expect.objectContaining({ type: "text", text: expect.stringContaining("Invalid input for add_clip") })
    )
  })

  it("keeps tool calls scoped to the project selected in chat", async () => {
    const result = await executeChatTool("get_project", { projectId: "another-project" }, "test-user", "current-project")
    expect(result.isError).toBe(true)
    expect(result.content).toContainEqual(
      expect.objectContaining({ type: "text", text: expect.stringContaining("scoped to project") })
    )
  })
})
