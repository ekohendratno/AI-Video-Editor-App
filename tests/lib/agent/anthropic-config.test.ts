import { afterEach, describe, expect, it, vi } from "vitest"

import { getAnthropicCompatibleConfig } from "@/lib/agent/anthropic-config"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("Anthropic-compatible model configuration", () => {
  it("uses the configured base URL, bearer token, and free OpenRouter model", () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://openrouter.ai/api")
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "test-openrouter-token")
    vi.stubEnv("ANTHROPIC_API_KEY", "")
    vi.stubEnv("ANTHROPIC_MODEL", "openrouter/free")

    expect(getAnthropicCompatibleConfig()).toEqual({
      apiKey: "test-openrouter-token",
      endpoint: "https://openrouter.ai/api/v1/messages",
      model: "openrouter/free",
      headers: { Authorization: "Bearer test-openrouter-token" },
    })
  })

  it("preserves direct Anthropic API-key authentication when no auth token is set", () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "")
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "")
    vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic-key")
    vi.stubEnv("ANTHROPIC_MODEL", "")
    vi.stubEnv("ANTHROPIC_DEFAULT_HAIKU_MODEL", "")

    expect(getAnthropicCompatibleConfig()).toEqual({
      apiKey: "test-anthropic-key",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "claude-3-5-haiku-latest",
      headers: { "x-api-key": "test-anthropic-key" },
    })
  })

  it("returns null without a server-side credential", () => {
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "")
    vi.stubEnv("ANTHROPIC_API_KEY", "")

    expect(getAnthropicCompatibleConfig()).toBeNull()
  })
})
