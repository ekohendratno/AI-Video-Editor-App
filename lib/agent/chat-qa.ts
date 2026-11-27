import "server-only"

import { pickFrames } from "@/lib/agent/frames"
import { checkChatProject, inferScenePlanFromClips, scenePlanFromAssistantText } from "@/lib/agent/chat-quality"
import { sceneRenderTimes } from "@/lib/agent/design-kit"
import { resolveProject } from "@/lib/agent/resolve"
import { FRAME_SIZE, MAX_FRAMES } from "@/lib/agent/frames"
import { renderFramesLocally } from "@/lib/render/local-render"

type AnthropicBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } }

export async function renderChatQualityPass(userId: string, projectId: string, assistantText: string) {
  const project = await resolveProject(userId, projectId)
  const duration = project.durationInFrames / project.fps
  const plannedScenes = scenePlanFromAssistantText(assistantText)
  const scenes = plannedScenes ?? inferScenePlanFromClips(project.doc.clips, duration, project.fps)
  const plannedTimes = sceneRenderTimes({ scenes }, project.fps)
  const times = plannedTimes.length
    ? plannedTimes
    : pickFrames(project, { count: Math.min(MAX_FRAMES, 3) }).map((frame) => frame / project.fps)
  const frames = pickFrames(project, { times })
  const content: AnthropicBlock[] = []
  const problems = checkChatProject(project, plannedScenes)
  let rendered = 0

  for (let offset = 0; offset < frames.length; offset += MAX_FRAMES) {
    const output = await renderFramesLocally({
      userId,
      projectId: project.id,
      width: project.width,
      height: project.height,
      fps: project.fps,
      durationInFrames: project.durationInFrames,
      doc: project.doc,
      frames: frames.slice(offset, offset + MAX_FRAMES),
      size: FRAME_SIZE,
    })
    for (const frame of output.frames) {
      if (!frame.jpeg) {
        problems.push(`Frame ${frame.frame} failed to render: ${frame.error ?? "unknown error"}.`)
        content.push({ type: "text", text: `Frame ${frame.frame} failed to render: ${frame.error ?? "unknown error"}.` })
        continue
      }
      rendered++
      content.push({
        type: "text",
        text: `QA frame at ${(frame.frame / project.fps).toFixed(2)}s (frame ${frame.frame}).`,
      })
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: frame.jpeg } })
    }
  }

  const allProblems = [...new Set(problems)]
  content.unshift({
    type: "text",
    text: [
      `Automatic QA rendered ${rendered}/${frames.length} entrance/mid/exit frames for "${project.name}".`,
      allProblems.length
        ? `Checks failed:\n${allProblems.map((problem) => `- ${problem}`).join("\n")}`
        : "Checks passed: no gaps, same-track overlaps, text outside the safe zone/canvas, or detected SFX alignment/source-range issues.",
      "Inspect the attached frames. If a check or visual issue remains, fix it and render again. Do not claim completion until the latest pass is clean.",
    ].join("\n\n"),
  })

  console.info(
    `[motion-chat] automatic render_frames QA: ${rendered}/${frames.length} frames; ${allProblems.length} issue(s); ${times.map((time) => time.toFixed(2)).join(", ")}s`
  )

  return { content, problems: allProblems, rendered, times }
}
