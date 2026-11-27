import type { Clip } from "@/lib/project/schema"
import { docChecks } from "@/lib/agent/frames"
import { checkTimelineOverlaps, ScenePlanSchema, validateScenePlan, type Scene, type ScenePlan } from "@/lib/agent/design-kit"
import type { ProjectWithDoc } from "@/types/project"

const REPLACE_TIMELINE = /^\s*(?:ganti|replace)\s+timeline\s*:\s*([\s\S]+)$/i
const VIDEO_CREATION_REQUEST =
  /(?:buat(?:kan)?|bikin|create|make|generate)\s+(?:(?:kan|a|an|the)\s+)?(?:video|animasi|animation|motion(?:\s+graphic)?|explainer)\b|video\s+(?:(?:9\s*:\s*16|16\s*:\s*9|1\s*:\s*1)\s+)?tentang\b/i

export function parseTimelineReplacement(message: string) {
  const match = message.match(REPLACE_TIMELINE)
  return match?.[1]?.trim() || null
}

export function needsTimelineReplacementConfirmation(message: string, clipCount: number, recognizedTopic: boolean) {
  return clipCount > 0 && !parseTimelineReplacement(message) && (recognizedTopic || VIDEO_CREATION_REQUEST.test(message))
}

export function requiresLocalChatConfirmation(message: string) {
  return /\b(?:hapus|delete|remove|buang|bersihkan|clear)\b/i.test(message)
}

export function checkSfxAlignment(
  scenes: Scene[],
  clips: Array<{
    id: string
    name: string
    type: string
    from: number
    durationInFrames: number
    mediaId?: string
    trimStartFrames?: number
  }>,
  fps: number,
  checkSceneStarts = true
) {
  const effects = clips.filter((clip) => clip.type === "audio" && /(?:^|[\s·])sfx(?:$|[\s·])|sound effect/i.test(clip.name))
  const problems: string[] = []

  for (const scene of checkSceneStarts ? scenes : []) {
    if (!scene.sfx) continue
    const aligned = effects.some((clip) => Math.abs(clip.from / fps - scene.start) <= 1 / fps)
    if (!aligned) problems.push(`No SFX is aligned to scene "${scene.title}" at ${scene.start.toFixed(2)}s.`)
  }

  const bySource = new Map<string, typeof effects>()
  for (const effect of effects) {
    if (effect.mediaId) bySource.set(effect.mediaId, [...(bySource.get(effect.mediaId) ?? []), effect])
  }
  for (const [source, sourceClips] of bySource) {
    const sorted = [...sourceClips].sort((a, b) => (a.trimStartFrames ?? 0) - (b.trimStartFrames ?? 0))
    for (let i = 1; i < sorted.length; i++) {
      const previousStart = sorted[i - 1].trimStartFrames ?? 0
      const previousEnd = previousStart + sorted[i - 1].durationInFrames
      const currentStart = sorted[i].trimStartFrames ?? 0
      if (currentStart < previousEnd) {
        problems.push(`SFX clips ${sorted[i - 1].id} and ${sorted[i].id} replay an overlapping source range from ${source}.`)
      }
    }
  }

  return problems
}

export function checkChatProject(project: ProjectWithDoc, scenes?: Scene[]) {
  const duration = project.durationInFrames / project.fps
  const problems = docChecks(project.doc, project)
  problems.push(...checkTimelineOverlaps(project.doc.clips))
  problems.push(...checkSfxAlignment(scenes ?? [], project.doc.clips, project.fps, Boolean(scenes?.length)))
  if (scenes?.length) {
    problems.push(...validateScenePlan({ scenes } satisfies ScenePlan, duration))
    if (
      scenes.some(
        (scene) =>
          !scene.motion.includes("spring") ||
          !scene.motion.includes("loop") ||
          !scene.motion.includes("eased exit")
      )
    ) {
      problems.push("Every scene plan needs a spring entrance, living loop, and eased exit.")
    }
    if (new Set(scenes.map((scene) => scene.accent.toLowerCase())).size !== scenes.length) {
      problems.push("Each scene must use its own accent colour.")
    }
    if (scenes.some((scene) => scene.title.length > 150)) problems.push("Scene title copy may overflow its designed bounds.")
  }

  const isVertical = project.format === "9:16"
  for (const clip of project.doc.clips) {
    if (clip.type !== "text") continue
    const { x, y, width, height, scale } = clip.transform
    const right = x + width * scale
    const bottom = y + height * scale
    if (x < 0 || y < 0 || right > project.width || bottom > project.height) {
      problems.push(`Text clip "${clip.name}" extends beyond the canvas.`)
    }
    if (isVertical && (x < 90 || y < 300 || right > 990 || bottom > 1500)) {
      problems.push(`Text clip "${clip.name}" leaves the 9:16 safe zone.`)
    }
    if (clip.fontSize < 30) problems.push(`Text clip "${clip.name}" is below the 30px body minimum.`)
    if (clip.text.length > 150) problems.push(`Text clip "${clip.name}" may overflow its designed scene bounds.`)
  }

  return [...new Set(problems)]
}

export function scenePlanFromAssistantText(text: string): Scene[] | undefined {
  const starts = [...text.matchAll(/\{\s*"scenes"\s*:/g)]
  for (const match of starts.reverse()) {
    const start = match.index
    if (start === undefined) continue
    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < text.length; i++) {
      const char = text[i]
      if (inString) {
        if (escaped) escaped = false
        else if (char === "\\") escaped = true
        else if (char === '"') inString = false
        continue
      }
      if (char === '"') inString = true
      else if (char === "{") depth++
      else if (char === "}" && --depth === 0) {
        try {
          const parsed = ScenePlanSchema.safeParse(JSON.parse(text.slice(start, i + 1)))
          if (parsed.success) return parsed.data.scenes
        } catch {
          break
        }
        break
      }
    }
  }
  return undefined
}

export function inferScenePlanFromClips(clips: Clip[], duration: number, fps: number): Scene[] {
  const visual = clips.filter((clip) => clip.type !== "audio").sort((a, b) => a.from - b.from)
  const intervals: Array<{ start: number; end: number }> = []
  for (const clip of visual) {
    const start = clip.from / fps
    const end = (clip.from + clip.durationInFrames) / fps
    const previous = intervals[intervals.length - 1]
    if (previous && start <= previous.end + 0.1) previous.end = Math.max(previous.end, end)
    else intervals.push({ start, end })
  }

  if (intervals.length === 0) return []
  const bounded = intervals.map((item) => ({ start: Math.max(0, item.start), end: Math.min(duration, item.end) }))
  if (bounded[0].start > 0) bounded.unshift({ start: 0, end: bounded[0].start })
  if (bounded[bounded.length - 1].end < duration) bounded.push({ start: bounded[bounded.length - 1].end, end: duration })

  return bounded.map((interval, index) => ({
    ...interval,
    title: `Scene ${index + 1}`,
    accent: "#ffffff",
    motion: "rendered timeline",
    sfx: "unspecified",
  }))
}
