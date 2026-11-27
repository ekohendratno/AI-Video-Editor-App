import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { randomUUID } from "node:crypto"

import { describe, expect, it } from "vitest"

import { addClipOps, addClipSchema } from "@/lib/agent/clip-spec"
import { createTopicScenePlan, topicSpecForRequest } from "@/lib/agent/topic-video-content"
import { checkTimelineOverlaps, sceneRenderTimes, validateScenePlan } from "@/lib/agent/design-kit"
import { docChecks } from "@/lib/agent/frames"
import { validateCode } from "@/lib/code-clips/validate"
import { renderFramesLocally, renderVideoLocally, type LocalExportPayload } from "@/lib/render/local-render"
import { probeVideoFile } from "@/lib/render/probe"
import { EMPTY_DOC } from "@/lib/project/schema"
import { applyOps, type ProjectData } from "@/lib/project/ops"
import type { ProjectWithDoc } from "@/types/project"

const enabled = process.env.RUN_MOTION_RENDER_ACCEPTANCE === "1"
const outputDirectory = process.env.MOTION_RENDER_ACCEPTANCE_DIR
const width = 1080
const height = 1920
const fps = 30

const topics = [
  "video 9:16 tentang 4 komponen komputer",
  "fakta unik siput",
  "palung Mariana",
]

function backgroundCode(accent: string) {
  return `
ctx.fillStyle = "#07111f";
ctx.fillRect(0, 0, w, h);
for (let i = 0; i < 3; i++) {
  const x = w * (0.2 + i * 0.3) + Math.sin(t * (0.3 + i * 0.08) + i) * 90;
  const y = h * (0.2 + i * 0.27) + Math.cos(t * (0.24 + i * 0.06) + i) * 80;
  const radius = 180 + i * 35;
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, "${accent}55");
  gradient.addColorStop(1, "${accent}00");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}
ctx.strokeStyle = "rgba(255,255,255,0.055)";
ctx.lineWidth = 1;
for (let y = 0; y < h; y += 80) {
  ctx.beginPath();
  ctx.moveTo(0, y + (t * 8) % 80);
  ctx.lineTo(w, y + (t * 8) % 80);
  ctx.stroke();
}
ctx.fillStyle = "${accent}";
ctx.globalAlpha = 0.9;
ctx.beginPath();
M.roundRect(ctx, 90, 1630, Math.max(8, (w - 180) * u), 10, 5);
ctx.fill();
ctx.globalAlpha = 1;
`
}

function sceneCode(title: string, body: string, accent: string, sceneIndex: number) {
  const safeTitle = JSON.stringify(title)
  const safeBody = JSON.stringify(body)
  return `
const enter = M.ease.outBack(M.clamp(t / 0.42));
const exit = u > 0.9 ? M.ease.inCubic(M.clamp((u - 0.9) / 0.1)) : 0;
const pulse = 0.5 + 0.5 * Math.sin(t * 4);
ctx.save();
ctx.translate(w / 2, h / 2 + (1 - enter) * 72 - exit * 50);
ctx.scale(Math.max(0.001, enter * (1 - exit * 0.06)), Math.max(0.001, enter * (1 - exit * 0.06)));
ctx.translate(-w / 2, -h / 2);
ctx.globalAlpha = 1 - exit;
ctx.shadowColor = "${accent}";
ctx.shadowBlur = 12 + pulse * 18;
ctx.fillStyle = "rgba(9,18,34,0.94)";
ctx.beginPath();
M.roundRect(ctx, 72, 430, w - 144, 940, 40);
ctx.fill();
ctx.shadowBlur = 0;
ctx.strokeStyle = "${accent}";
ctx.lineWidth = 4;
ctx.beginPath();
M.roundRect(ctx, 74, 432, w - 148, 936, 38);
ctx.stroke();
const titleText = ${safeTitle};
ctx.font = "900 68px Arial";
const titleSize = M.fitText(ctx, titleText, w - 240, 68);
ctx.font = "900 " + titleSize + "px Arial";
ctx.textAlign = "center";
ctx.textBaseline = "middle";
ctx.fillStyle = "#ffffff";
ctx.globalAlpha *= M.clamp((t - 0.08) / 0.35);
ctx.fillText(titleText, w / 2, 650);
ctx.globalAlpha = (1 - exit) * M.clamp((t - 0.35) / 0.3);
ctx.fillStyle = "${accent}";
ctx.fillRect(220, 710, (w - 440) * M.clamp((t - 0.35) / 0.5), 6);
const words = String(${safeBody}).split(" ");
const lines = [];
let line = "";
ctx.font = "500 36px Arial";
for (let i = 0; i < words.length; i++) {
  const next = line ? line + " " + words[i] : words[i];
  if (line && ctx.measureText(next).width > w - 260) {
    lines.push(line);
    line = words[i];
  } else {
    line = next;
  }
}
if (line) lines.push(line);
for (let i = 0; i < Math.min(lines.length, 6); i++) {
  const alpha = M.clamp((t - 0.55 - i * 0.12) / 0.28);
  ctx.globalAlpha = (1 - exit) * alpha;
  ctx.fillStyle = "#eaf2ff";
  ctx.fillText(lines[i], w / 2, 830 + i * 62 + (1 - alpha) * 18);
}
ctx.globalAlpha = (1 - exit) * (0.45 + pulse * 0.45);
ctx.strokeStyle = "${accent}";
ctx.setLineDash([12, 12]);
ctx.lineDashOffset = -t * 30;
ctx.beginPath();
ctx.arc(w / 2, 1160, 120 + pulse * 8, 0, Math.PI * 2);
ctx.stroke();
ctx.setLineDash([]);
if (${sceneIndex} === 6) {
  for (let i = 0; i < 32; i++) {
    const seed = i + 71;
    const x = M.rand(seed) * w;
    const y = (t * 150 + M.rand(seed + 13) * h) % h;
    ctx.globalAlpha = (1 - exit) * (0.25 + M.rand(seed + 23) * 0.75);
    ctx.fillStyle = i % 2 ? "${accent}" : "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 4 + M.rand(seed + 31) * 7, 0, Math.PI * 2);
    ctx.fill();
  }
}
ctx.restore();
`
}

function buildProject(topic: NonNullable<ReturnType<typeof topicSpecForRequest>>) {
  const duration = 37
  const plan = createTopicScenePlan(topic, duration)
  let state: ProjectData = {
    name: topic.title,
    format: "9:16",
    durationInFrames: duration * fps,
    doc: structuredClone(EMPTY_DOC),
  }
  const addCode = (name: string, at: number, seconds: number, code: string, track: "new-top" | "new-bottom") => {
    const spec = addClipSchema.parse({
      kind: "code",
      name,
      code,
      at,
      duration: seconds,
      track,
    })
    const { ops } = addClipOps(state, spec, { width, height, newId: () => randomUUID() })
    state = applyOps(state, ops)
  }

  for (const [index, scene] of plan.scenes.entries()) {
    const durationSec = scene.end - scene.start
    const fact = topic.facts[index - 2]
    const title = scene.title
    const body =
      index === 0
        ? topic.hook
        : index === 1
          ? topic.overview
          : index === 6
            ? topic.recap
            : index === 7
              ? topic.closing
              : fact?.body ?? ""
    addCode(`Background ${index + 1}`, scene.start, durationSec, backgroundCode(scene.accent), "new-bottom")
    addCode(`Card ${index + 1}`, scene.start, durationSec, sceneCode(title, body, scene.accent, index), "new-top")
  }

  const project: ProjectWithDoc = {
    id: `acceptance-${randomUUID()}`,
    name: topic.title,
    format: "9:16",
    width,
    height,
    fps,
    durationInFrames: duration * fps,
    thumbnailUrl: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
    doc: state.doc,
  }
  return { project, plan }
}

describe("offline three-topic render acceptance", () => {
  it.each(topics)("builds a gap-free, deterministic code-clip fixture for %s", (request) => {
    const topic = topicSpecForRequest(request)
    if (!topic) throw new Error(`Unknown acceptance topic: ${request}`)
    const { project, plan } = buildProject(topic)
    expect(validateScenePlan(plan, project.durationInFrames / fps)).toEqual([])
    expect(docChecks(project.doc, project)).toEqual([])
    expect(checkTimelineOverlaps(project.doc.clips)).toEqual([])
    expect(project.doc.clips.every((clip) => clip.type === "code" && validateCode(clip.code) === null)).toBe(true)
    expect(new Set(plan.scenes.map((scene) => scene.accent)).size).toBe(plan.scenes.length)
    expect(plan.scenes.every((scene) => scene.motion.includes("spring") && scene.motion.includes("loop") && scene.motion.includes("eased exit"))).toBe(true)
  })

  it.runIf(enabled)(
    "renders entrance/mid/exit frames and probed MP4s without changing user projects",
    async () => {
      if (!outputDirectory) throw new Error("Set MOTION_RENDER_ACCEPTANCE_DIR to a disposable directory outside the repository.")
      await mkdir(outputDirectory, { recursive: true })

      for (const request of topics) {
        const topic = topicSpecForRequest(request)
        if (!topic) throw new Error(`Unknown acceptance topic: ${request}`)
        const { project, plan } = buildProject(topic)
        const duration = project.durationInFrames / fps
        expect(validateScenePlan(plan, duration)).toEqual([])
        expect(docChecks(project.doc, project)).toEqual([])
        expect(checkTimelineOverlaps(project.doc.clips)).toEqual([])

        const times = sceneRenderTimes(plan, fps)
        expect(times).toHaveLength(plan.scenes.length * 3)
        const frameNumbers = times.map((time) => Math.round(time * fps))
        for (let offset = 0; offset < frameNumbers.length; offset += 12) {
          const output = await renderFramesLocally({
            userId: "offline-acceptance",
            projectId: project.id,
            width,
            height,
            fps,
            durationInFrames: project.durationInFrames,
            doc: project.doc,
            frames: frameNumbers.slice(offset, offset + 12),
            size: 480,
          })
          expect(output.frames).toHaveLength(frameNumbers.slice(offset, offset + 12).length)
          expect(output.frames.every((frame) => Boolean(frame.jpeg))).toBe(true)
          for (const { frame, jpeg } of output.frames) {
            if ([frameNumbers[0], frameNumbers[6], frameNumbers[18]].includes(frame) && jpeg) {
              const label = topic.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")
              await writeFile(path.join(outputDirectory, `${label}-${frame}.jpg`), Buffer.from(jpeg, "base64"))
            }
          }
        }

        const exportPayload: LocalExportPayload = {
          exportId: randomUUID(),
          projectId: project.id,
          projectName: topic.title,
          userId: "offline-acceptance",
          doc: project.doc,
          width,
          height,
          fps,
          durationInFrames: project.durationInFrames,
          outputDirectory,
        }
        const rendered = await renderVideoLocally(exportPayload)
        const probe = await probeVideoFile(rendered.filePath)
        expect(probe.valid).toBe(true)
        expect(probe.width).toBe(width)
        expect(probe.height).toBe(height)
        expect(probe.fps).toBe(fps)
        expect(Math.abs(probe.duration_seconds - duration)).toBeLessThan(0.1)
        console.info(
          `[acceptance-render] ${topic.title}: ${rendered.filePath}, ${probe.width}x${probe.height}, ${probe.fps}fps, ${probe.duration_seconds}s, ${probe.video_codec}`
        )
      }
    },
    600_000
  )
})
