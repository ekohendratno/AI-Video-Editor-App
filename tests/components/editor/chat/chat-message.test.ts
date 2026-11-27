import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { ChatMessageContent } from "@/components/editor/chat/chat-message"

describe("chat message formatting", () => {
  it("renders emphasis, code, headings, and lists as formatted text", () => {
    const html = renderToStaticMarkup(
      createElement(ChatMessageContent, {
        content: "## Hasil\n**Tebal** dan *miring* serta `kode`.\n\n1. Pertama\n2. Kedua",
      })
    )

    expect(html).toContain("<strong")
    expect(html).toContain("<em>")
    expect(html).toContain("<code")
    expect(html).toContain("<ol")
    expect(html).toContain("Hasil")
  })

  it("treats HTML in a reply as plain text", () => {
    const html = renderToStaticMarkup(
      createElement(ChatMessageContent, { content: "<img src=x onerror=alert(1)>" })
    )

    expect(html).toContain("&lt;img")
    expect(html).not.toContain("<img")
  })

  it("removes decorative emoji from assistant replies when requested", () => {
    const html = renderToStaticMarkup(
      createElement(ChatMessageContent, { content: "🎬 **Video selesai**", cleanIcons: true })
    )

    expect(html).toContain("<strong")
    expect(html).not.toContain("🎬")
  })
})
