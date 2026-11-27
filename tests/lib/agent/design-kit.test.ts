import { describe, expect, it } from "vitest"

import {
  CHAT_SYSTEM_PROMPT,
  checkTimelineOverlaps,
  checkDesignPlan,
  DESIGN_KIT_CODE,
  sceneRenderTimes,
  syncSceneBoundaries,
  syncSceneStarts,
  validateScenePlan,
  type ScenePlan,
} from "@/lib/agent/design-kit"
import { validateCode } from "@/lib/code-clips/validate"
import { createTopicScenePlan, topicSpecForRequest, TOPIC_SFX_IDS } from "@/lib/agent/topic-video-content"

const plan: ScenePlan = {
  scenes: [
    { start: 0, end: 5, title: "Hook", accent: "#ff8059", motion: "spring entrance + living loop + eased exit", sfx: "pop" },
    { start: 5, end: 8, title: "Fact", accent: "#65d6ff", motion: "spring entrance + living loop + eased exit", sfx: "whip" },
    { start: 8, end: 10, title: "Recap", accent: "#9b8cff", motion: "spring entrance + living loop + eased exit", sfx: "chime" },
  ],
}

describe("chat motion design kit", () => {
  it("uses the prescribed motion workflow and the reskinnable worked example", () => {
    expect(CHAT_SYSTEM_PROMPT).toContain("Never edit blind")
    expect(CHAT_SYSTEM_PROMPT).toContain("37s 9:16")
    expect(CHAT_SYSTEM_PROMPT).toContain("never use Math.random")
    expect(CHAT_SYSTEM_PROMPT).toContain("render_frames")
  })

  it("provides reusable deterministic canvas helpers accepted by the code-clip validator", () => {
    expect(DESIGN_KIT_CODE).toContain("function drawCard")
    expect(DESIGN_KIT_CODE).toContain("function drawBadge")
    expect(DESIGN_KIT_CODE).toContain("function drawStepDots")
    expect(DESIGN_KIT_CODE).toContain("function drawTitleWithUnderline")
    expect(DESIGN_KIT_CODE).toContain("function wrapText")
    expect(DESIGN_KIT_CODE).toContain("function drawIcon")
    expect(DESIGN_KIT_CODE).toContain("function confetti")
    expect(DESIGN_KIT_CODE).toContain("function progressBar")
    expect(DESIGN_KIT_CODE).toContain("function techBackground")
    expect(DESIGN_KIT_CODE).not.toMatch(/Math\.random\s*\(/)
    expect(validateCode(DESIGN_KIT_CODE)).toBeNull()
  })

  it("rejects scene gaps and overlaps and aligns scene cuts to sentence ends", () => {
    expect(validateScenePlan(plan, 10)).toEqual([])
    expect(validateScenePlan({ scenes: [{ ...plan.scenes[0], end: 4 }, plan.scenes[1], plan.scenes[2]] }, 10)).toContain("Gap between scenes 1 and 2.")
    expect(validateScenePlan({ scenes: [{ ...plan.scenes[0], end: 6 }, plan.scenes[1], plan.scenes[2]] }, 10)).toContain("Scenes 1 and 2 overlap.")

    const synced = syncSceneBoundaries(plan, [{ start: 0, end: 2.4 }, { start: 2.5, end: 4.7 }], 1, 10)
    expect(synced.scenes[1].start).toBe(3.4)
    expect(synced.scenes[2].start).toBe(5.7)
    expect(validateScenePlan(synced, 10)).toEqual([])
  })

  it("chooses entrance, settled, and exit frames and catches SFX/legibility failures", () => {
    expect(sceneRenderTimes(plan, 30)).toHaveLength(9)
    const problems = checkDesignPlan(
      { scenes: plan.scenes.map((scene) => ({ ...scene, sfx: "same" })) },
      10,
      [
        { at: 0, duration: 1, source: "same-file" },
        { at: 0.5, duration: 1, source: "same-file" },
      ],
      { title: 40, body: 18, badge: 12 },
      { left: 20, top: 100, right: 1000, bottom: 1700 },
      ["x".repeat(151)]
    )
    expect(problems.join(" ")).toContain("replays a source range")
    expect(problems.join(" ")).toContain("below the minimum readable size")
    expect(problems.join(" ")).toContain("leaves the 9:16 safe zone")
    expect(problems.join(" ")).toContain("may overflow")
    expect(checkTimelineOverlaps([
      { id: "c1", trackId: "t1", from: 0, durationInFrames: 60 },
      { id: "c2", trackId: "t1", from: 59, durationInFrames: 30 },
    ])).toEqual(["Clips c1 and c2 overlap on track t1."])
  })

  it("uses sentence-end boundaries for the audio-sync tool and preserves even fallbacks", () => {
    expect(syncSceneStarts([0, 5, 8], [{ start: 0, end: 2.2 }, { start: 2.3, end: 5.1 }], 1, 10)).toEqual([0, 3.2, 6.1])
    expect(syncSceneStarts([0, 5, 8], [], 1, 10)).toEqual([0, 5, 8])
    expect(Number.isInteger(syncSceneStarts([0, 5, 8], [{ start: 0, end: 2.417 }], 1, 10)[1] * 30)).toBe(true)
  })

  it.each([
    ["video 9:16 tentang 4 komponen komputer", "4 KOMPONEN KOMPUTER"],
    ["fakta unik siput", "FAKTA UNIK SIPUT"],
    ["palung Mariana", "MISTERI PALUNG MARIANA"],
    ["buat video 9:16 tentang lapisan Bumi hingga angkasa", "LAPISAN BUMI HINGGA ANGKASA"],
  ])("creates a four-fact recap plan for %s", (message, title) => {
    const topic = topicSpecForRequest(message)
    expect(topic?.title).toBe(title)
    expect(topic?.facts).toHaveLength(4)
    expect(topic?.recap).toBeTruthy()
    if (!topic) throw new Error("Expected a recognized topic.")
    expect(topic.facts.every((fact) => fact.icon.length > 0)).toBe(true)
    const scenePlan = createTopicScenePlan(topic, 37)
    expect(scenePlan.scenes).toHaveLength(8)
    expect(validateScenePlan(scenePlan, 37)).toEqual([])
    expect(new Set(scenePlan.scenes.map((scene) => scene.accent)).size).toBe(8)
    expect(new Set(scenePlan.scenes.map((scene) => scene.sfx)).size).toBe(8)
    expect(scenePlan.scenes.map((scene) => scene.sfx)).toEqual(TOPIC_SFX_IDS)
    expect(scenePlan.scenes.every((scene) => scene.motion.includes("spring") && scene.motion.includes("loop") && scene.motion.includes("eased exit"))).toBe(true)
    expect(
      checkDesignPlan(
        scenePlan,
        37,
        scenePlan.scenes.map((scene) => ({ at: scene.start, duration: 0.2, source: scene.sfx })),
        { title: 68, body: 34, badge: 24 },
        { left: 90, top: 300, right: 990, bottom: 1500 }
      )
    ).toEqual([])
    expect(sceneRenderTimes(scenePlan, 30)).toHaveLength(24)
    expect(scenePlan.scenes[6].title).toBe(topic.recap)
    expect(scenePlan.scenes[6].motion).toContain("confetti")
  })
})
