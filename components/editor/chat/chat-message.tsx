import type { ReactNode } from "react"

const INLINE_MARKDOWN = /(\*\*.+?\*\*|__.+?__|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_)/g

function renderInline(text: string): ReactNode[] {
  return text.split(INLINE_MARKDOWN).filter(Boolean).map((part, index) => {
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) {
      return <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={index} className="rounded bg-background/70 px-1 py-0.5 font-mono text-[0.9em]">{part.slice(1, -1)}</code>
    }
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) {
      return <em key={index}>{part.slice(1, -1)}</em>
    }
    return part
  })
}

function isBlockStart(line: string) {
  return /^#{1,3}\s|^\s*(?:[-*]\s|\d+\.\s)|^\s*>|^\s*(?:---+|\*\*\*+)\s*$/.test(line)
}

/** Render the assistant's plain Markdown subset without allowing embedded HTML. */
export function ChatMessageContent({ content, cleanIcons = false }: { content: string; cleanIcons?: boolean }) {
  const displayContent = cleanIcons
    ? content.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+/gu, "").replace(/[ \t]{2,}/g, " ")
    : content
  const lines = displayContent.replace(/\r\n?/g, "\n").split("\n")
  const blocks: ReactNode[] = []

  for (let index = 0; index < lines.length;) {
    const line = lines[index]
    if (!line.trim()) {
      index++
      continue
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/)
    if (heading) {
      const className = heading[1].length === 1 ? "text-sm font-bold" : "font-semibold"
      blocks.push(<p key={index} className={className}>{renderInline(heading[2])}</p>)
      index++
      continue
    }

    if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
      blocks.push(<hr key={index} className="border-border/60" />)
      index++
      continue
    }

    if (/^\s*>/.test(line)) {
      const quote: string[] = []
      while (index < lines.length && /^\s*>/.test(lines[index])) {
        quote.push(lines[index++].replace(/^\s*>\s?/, ""))
      }
      blocks.push(<blockquote key={index} className="border-l-2 border-primary/50 pl-2 text-muted-foreground">{renderInline(quote.join(" "))}</blockquote>)
      continue
    }

    const listMatch = line.match(/^\s*(?:[-*]\s|(\d+)\.\s)/)
    if (listMatch) {
      const ordered = Boolean(listMatch[1])
      const items: string[] = []
      while (index < lines.length) {
        const item = lines[index].match(/^\s*(?:[-*]\s|(\d+)\.\s)(.+)$/)
        if (!item || Boolean(item[1]) !== ordered) break
        items.push(item[2])
        index++
      }
      const List = ordered ? "ol" : "ul"
      blocks.push(
        <List key={index} className={ordered ? "list-inside list-decimal space-y-0.5 pl-1" : "list-inside list-disc space-y-0.5 pl-1"}>
          {items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>)}
        </List>
      )
      continue
    }

    const paragraph = [line]
    index++
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index])) {
      paragraph.push(lines[index++])
    }
    blocks.push(<p key={index} className="whitespace-pre-wrap">{paragraph.map((part, partIndex) => <span key={partIndex}>{partIndex > 0 && <br />}{renderInline(part)}</span>)}</p>)
  }

  return <div className="space-y-2 break-words leading-relaxed">{blocks}</div>
}
