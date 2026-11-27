import "server-only"

export interface AnthropicCompatibleConfig {
  apiKey: string
  endpoint: string
  model: string
  headers: Record<string, string>
}

export function getAnthropicCompatibleConfig(): AnthropicCompatibleConfig | null {
  const authToken = process.env.ANTHROPIC_AUTH_TOKEN?.trim()
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  const credential = authToken || apiKey
  if (!credential) return null

  const baseUrl = (process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").trim().replace(/\/+$/, "")
  const endpoint = `${baseUrl}/v1/messages`
  const headers: Record<string, string> = authToken
    ? { Authorization: `Bearer ${authToken}` }
    : { "x-api-key": credential }

  return {
    apiKey: credential,
    endpoint,
    model: process.env.ANTHROPIC_MODEL?.trim() || process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL?.trim() || "claude-3-5-haiku-latest",
    headers,
  }
}
