import { describe, expect, it } from "vitest"

import {
  checkSfxAlignment,
  needsTimelineReplacementConfirmation,
  parseTimelineReplacement,
  requiresLocalChatConfirmation,
  scenePlanFromAssistantText,
} from "@/lib/agent/chat-quality"

describe("chat quality safeguards", () => {
  it("only asks before a new video replaces a non-empty timeline", () => {
    expect(needsTimelineReplacementConfirmation("fakta unik siput", 0, true)).toBe(false)
    expect(needsTimelineReplacementConfirmation("fakta unik siput", 4, true)).toBe(true)
    expect(needsTimelineReplacementConfirmation("Buat video tentang hutan", 4, false)).toBe(true)
    expect(needsTimelineReplacementConfirmation("Ubah warna judul jadi biru", 4, false)).toBe(false)
    expect(needsTimelineReplacementConfirmation("Ganti timeline: fakta unik siput", 4, true)).toBe(false)
    expect(parseTimelineReplacement("Ganti timeline: fakta unik siput")).toBe("fakta unik siput")
  })

  it("requires explicit approval for local deletion commands", () => {
    expect(requiresLocalChatConfirmation("hapus klip judul")).toBe(true)
    expect(requiresLocalChatConfirmation("bersihkan timeline")).toBe(true)
    expect(requiresLocalChatConfirmation("ubah warna judul jadi biru")).toBe(false)
  })

  it("extracts a JSON scene plan from assistant output", () => {
    const scenes = scenePlanFromAssistantText(
      'Rencana:\n{\n  "scenes": [{"start":0,"end":5,"title":"Hook","accent":"#ff8059","motion":"spring loop eased exit","sfx":"pop"}]\n}\nSaya lanjutkan.'
    )
    expect(scenes?.[0].title).toBe("Hook")
    const latest = scenePlanFromAssistantText(
      '{"scenes":[{"start":0,"end":5,"title":"Old","accent":"#ff8059","motion":"spring loop eased exit","sfx":"pop"}]}\n{"scenes":[{"start":0,"end":5,"title":"New","accent":"#65d6ff","motion":"spring loop eased exit","sfx":"chime"}]}'
    )
    expect(latest?.[0].title).toBe("New")
    expect(scenePlanFromAssistantText("No JSON plan")).toBeUndefined()
  })

  it("detects unaligned SFX and replayed source ranges", () => {
    const scenes = [
      { start: 1, end: 3, title: "Hook", accent: "#ff8059", motion: "spring loop eased exit", sfx: "pop" },
      { start: 3, end: 5, title: "Fact", accent: "#65d6ff", motion: "spring loop eased exit", sfx: "chime" },
    ]
    const problems = checkSfxAlignment(
      scenes,
      [
        { id: "s1", name: "sfx · pop", type: "audio", from: 30, durationInFrames: 15, mediaId: "same", trimStartFrames: 0 },
        { id: "s2", name: "sfx · chime", type: "audio", from: 120, durationInFrames: 15, mediaId: "same", trimStartFrames: 10 },
      ],
      30
    )
    expect(problems).toContain("No SFX is aligned to scene \"Fact\" at 3.00s.")
    expect(problems.some((problem) => problem.includes("replay an overlapping source range"))).toBe(true)
  })
})
