import "server-only"

import { readFile } from "node:fs/promises"
import path from "node:path"

import { applyAgentEdit } from "@/lib/agent/apply"
import { docChecks } from "@/lib/agent/frames"
import { resolveProject } from "@/lib/agent/resolve"
import { addClipOps } from "@/lib/agent/clip-spec"
import {
  checkDesignPlan,
  DESIGN_KIT_CODE,
  DESIGN_KIT_ELEMENT_NAME,
  DESIGN_KIT_PARAM_SCHEMA,
  checkTimelineOverlaps,
  sceneRenderTimes,
  syncSceneBoundaries,
  validateScenePlan,
  type Scene,
  type ScenePlan,
  type VoiceTiming,
} from "@/lib/agent/design-kit"
import { createVoiceover } from "@/lib/agent/voiceover"
import { uploadBytes } from "@/lib/agent/imagekit-upload"
import { createElement, listElements } from "@/lib/elements"
import { saveElementSchema } from "@/lib/elements/validation"
import { renderFramesLocally } from "@/lib/render/local-render"
import { createMedia, listMedia } from "@/lib/media"
import { getOwnedMedia } from "@/lib/media-transcript"
import { applyOps, type Op, type ProjectData } from "@/lib/project/ops"
import { FORMATS, FPS } from "@/lib/project/formats"
import { projectChannel, publish } from "@/lib/realtime/bus"
import { SOUND_EFFECTS } from "@/lib/sfx"
import type { MediaDragPayload } from "@/lib/media-drag"
import type { ProjectWithDoc } from "@/types/project"
import { createTopicScenePlan, TOPIC_SFX_IDS, type TopicSpec } from "@/lib/agent/topic-video-content"

const VIDEO_SECONDS = 37
const VOICE_LEAD_IN = 1
const QA_RENDER_SIZE = 480
const QA_MAX_ITERATIONS = 3

function scenePalette(plan: ScenePlan) {
  return plan.scenes.map((scene) => scene.accent).join(",")
}

function makeSceneParams(mode: string, scene: Scene, plan: ScenePlan, spec: TopicSpec, index: number) {
  const fact = spec.facts[index - 2]
  const icons = spec.facts.map((item) => item.icon).join("|")
  const labels = spec.facts.map((item) => item.title).join("|")
  const progressStart = plan.scenes[0].start
  const progressEnd = plan.scenes[6].start
  return {
    mode,
    title: fact?.title ?? (index === 0 ? spec.title : index === 1 ? spec.overview : index === 6 ? spec.recap : spec.closing),
    body: mode === "overview" || mode === "recap" ? labels : fact?.body ?? (index === 0 ? spec.hook : index === 6 ? spec.recap : spec.closing),
    icon: mode === "overview" || mode === "recap" ? icons : fact?.icon ?? spec.facts[0].icon,
    accent: scene.accent,
    palette: scenePalette(plan),
    step: Math.max(1, Math.min(4, index - 1)),
    sceneStarts: plan.scenes.map((item) => item.start.toFixed(2)).join(","),
    markers: plan.scenes
      .filter((item) => item.start >= progressStart && item.start <= progressEnd)
      .map((item) => ((item.start - progressStart) / Math.max(0.001, progressEnd - progressStart)).toFixed(4))
      .join(","),
  }
}

async function ensureDesignKit(userId: string) {
  const existing = (await listElements(userId)).find((element) => element.name === DESIGN_KIT_ELEMENT_NAME)
  if (existing) return existing
  const input = saveElementSchema.parse({
    name: DESIGN_KIT_ELEMENT_NAME,
    category: "callouts",
    layout: "full",
    code: DESIGN_KIT_CODE,
    paramSchema: DESIGN_KIT_PARAM_SCHEMA,
    defaultParams: {},
    fonts: ["Montserrat"],
    defaultDurationInFrames: VIDEO_SECONDS * FPS,
  })
  return createElement(userId, input, "claude")
}

async function ensureSoundMedia(userId: string, projectId: string, effectId: string, existing: Awaited<ReturnType<typeof listMedia>>) {
  const effect = SOUND_EFFECTS.find((item) => item.id === effectId)
  if (!effect) throw new Error(`Unknown sound effect "${effectId}".`)
  const name = `Motion Design Kit · ${effect.id}`
  const match = existing.find((media) => media.name === name)
  if (match) return match
  const bytes = await readFile(path.join(process.cwd(), "public", "sfx", effect.file))
  const uploaded = await uploadBytes(bytes, name, userId, projectId)
  if (uploaded.kind !== "audio") throw new Error(`SFX "${effect.id}" was not recognized as audio.`)
  return createMedia(userId, projectId, uploaded)
}

function appendElement(
  state: ProjectData,
  element: Awaited<ReturnType<typeof ensureDesignKit>>,
  params: Record<string, unknown>,
  at: number,
  duration: number,
  track: "new-top" | "new-bottom",
  width: number,
  height: number
) {
  const result = addClipOps(
    state,
    { kind: "element", elementId: element.id, params, at, duration, track },
    { width, height, newId: () => crypto.randomUUID(), element }
  )
  return { ops: result.ops, state: applyOps(state, result.ops) }
}

function makeNarration(spec: TopicSpec) {
  return [
    spec.hook,
    spec.overview,
    ...spec.facts.map((fact) => `${fact.title}. ${fact.body}`),
    spec.recap,
    spec.closing,
  ].join(" ")
}

function sceneAudioTimes(plan: ScenePlan, effects: Awaited<ReturnType<typeof ensureSoundMedia>>[]) {
  return plan.scenes.map((scene, index) => {
    const effect = SOUND_EFFECTS.find((item) => item.id === scene.sfx)!
    return {
      at: scene.start,
      duration: Math.min(effect.length, 0.55),
      source: effects[index].imagekitFileId,
    }
  })
}

function qaPlan(plan: ScenePlan, duration: number, audio: ReturnType<typeof sceneAudioTimes>, spec: TopicSpec) {
  return checkDesignPlan(
    plan,
    duration,
    audio,
    { title: 68, body: 34, badge: 24 },
    { left: 90, top: 300, right: 990, bottom: 1500 },
    [spec.hook, spec.overview, ...spec.facts.flatMap((fact) => [fact.title, fact.body]), spec.recap, spec.closing]
  )
}

async function renderDesignFrames(userId: string, project: ProjectWithDoc, plan: ScenePlan) {
  const times = sceneRenderTimes(plan, project.fps)
  const frames = times.map((time) => Math.min(project.durationInFrames - 1, Math.max(0, Math.round(time * project.fps))))
  const uniqueFrames = [...new Set(frames)]
  let rendered = 0
  for (let offset = 0; offset < uniqueFrames.length; offset += 12) {
    const chunk = uniqueFrames.slice(offset, offset + 12)
    const output = await renderFramesLocally({
      userId,
      projectId: project.id,
      width: project.width,
      height: project.height,
      fps: project.fps,
      durationInFrames: project.durationInFrames,
      doc: project.doc,
      frames: chunk,
      size: QA_RENDER_SIZE,
    })
    const failed = output.frames.filter((frame) => !frame.jpeg)
    if (failed.length) {
      throw new Error(`QA render failed at frame${failed.length === 1 ? "" : "s"} ${failed.map((frame) => `${frame.frame}${frame.error ? ` (${frame.error})` : ""}`).join(", ")}.`)
    }
    rendered += output.frames.length
  }
  return { rendered, times }
}

export async function createDesignedTopicVideo(userId: string, project: ProjectWithDoc, spec: TopicSpec) {
  const kit = await ensureDesignKit(userId)
  const existingMedia = await listMedia(project.id)
  const transcriptRows = await Promise.all(
    existingMedia.filter((media) => media.transcriptSource).map((media) => getOwnedMedia(userId, project.id, media.id))
  )
  const inspectedTranscriptCount = transcriptRows.filter((media) => media?.transcript).length
  console.info(`[motion-chat] inspected project and ${existingMedia.length} media item(s); ${inspectedTranscriptCount} stored transcript(s) available`)
  const effects = await Promise.all(TOPIC_SFX_IDS.map((id) => ensureSoundMedia(userId, project.id, id, existingMedia)))

  const voice = await createVoiceover({
    text: makeNarration(spec),
    voice: "id-ID-GadisNeural",
    maxSeconds: 33,
    projectId: project.id,
    userId,
  }).catch((error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error)
    console.warn(`[motion-chat] voiceover unavailable; timing scenes evenly: ${reason}`)
    return null
  })

  const duration = Math.max(VIDEO_SECONDS, Math.ceil((voice?.durationSec ?? 0) + VOICE_LEAD_IN + 1.5))
  const basePlan = createTopicScenePlan(spec, duration)
  const timings = (voice?.timing ?? []) as VoiceTiming[]
  const plan = syncSceneBoundaries(basePlan, timings, VOICE_LEAD_IN, duration)
  const sceneAudio = sceneAudioTimes(plan, effects)
  const planProblems = qaPlan(plan, duration, sceneAudio, spec)
  if (planProblems.length) throw new Error(`Scene plan QA failed: ${planProblems.join(" ")}`)

  const { width, height } = FORMATS["9:16"]
  const voiceMediaRow = voice ? await getOwnedMedia(userId, project.id, voice.mediaId) : null
  if (voice && !voiceMediaRow) throw new Error("Generated voiceover media could not be found in this project.")
  const voiceMedia: MediaDragPayload | null = voiceMediaRow
    ? {
        id: voiceMediaRow.id,
        kind: voiceMediaRow.kind,
        name: voiceMediaRow.name,
        url: voiceMediaRow.url,
        thumbnailUrl: voiceMediaRow.thumbnailUrl,
        width: voiceMediaRow.width,
        height: voiceMediaRow.height,
        durationSec: voiceMediaRow.durationSec,
      }
    : null

  await applyAgentEdit(userId, project.id, (initialState) => {
    const removeOldClips = initialState.doc.clips.map((clip) => ({ type: "removeClip" as const, clipId: clip.id }))
    let state = removeOldClips.length ? applyOps(initialState, removeOldClips) : initialState
    const ops: Op[] = [...removeOldClips]
    ops.push({ type: "updateProject", patch: { name: `Motion · ${spec.title}`, format: "9:16", durationInFrames: duration * FPS } })

    let added = appendElement(state, kit, {
      ...makeSceneParams("background", plan.scenes[0], plan, spec, 0),
    }, 0, duration, "new-bottom", width, height)
    state = added.state
    ops.push(...added.ops)

    for (let i = 0; i < plan.scenes.length; i++) {
      const scene = plan.scenes[i]
      const modes = ["hook", "overview", "fact", "fact", "fact", "fact", "recap", "closing"]
      const mode = modes[i]
      added = appendElement(state, kit, makeSceneParams(mode, scene, plan, spec, i), scene.start, scene.end - scene.start, "new-top", width, height)
      state = added.state
      ops.push(...added.ops)
    }

    const progressScene: Scene = { ...plan.scenes[0], start: VOICE_LEAD_IN, end: Math.max(VOICE_LEAD_IN + 1, plan.scenes[6].start) }
    added = appendElement(
      state,
      kit,
      makeSceneParams("progress", progressScene, plan, spec, 0),
      progressScene.start,
      progressScene.end - progressScene.start,
      "new-top",
      width,
      height
    )
    state = added.state
    ops.push(...added.ops)

    if (voice && voiceMedia) {
      const audio = addClipOps(
        state,
        { kind: "media", mediaId: voice.mediaId, at: VOICE_LEAD_IN, duration: voice.durationSec, volume: 1, track: "new-bottom" },
        { width, height, newId: () => crypto.randomUUID(), media: voiceMedia }
      )
      state = applyOps(state, audio.ops)
      ops.push(...audio.ops)
    }

    for (let i = 0; i < effects.length; i++) {
      const media = effects[i]
      const audio = addClipOps(
        state,
        {
          kind: "media",
          mediaId: media.id,
          at: plan.scenes[i].start,
          duration: sceneAudio[i].duration,
          volume: 0.75,
          track: "new-bottom",
        },
        { width, height, newId: () => crypto.randomUUID(), media }
      )
      state = applyOps(state, audio.ops)
      ops.push(...audio.ops)
    }
    return ops
  })

  const finalProject = { ...project, format: "9:16" as const, width, height, fps: FPS, durationInFrames: duration * FPS }
  const freshDocResult = await resolveProject(userId, project.id)
  const renderProject = { ...finalProject, doc: freshDocResult.doc, version: freshDocResult.version }

  const docProblems = validateScenePlan(plan, duration)
  docProblems.push(...docChecks(renderProject.doc, { width, height, fps: FPS, durationInFrames: duration * FPS, format: "9:16" }))
  docProblems.push(...checkTimelineOverlaps(renderProject.doc.clips))
  const visual = renderProject.doc.clips.filter((clip) => clip.type !== "audio")
  if (!visual.some((clip) => clip.from === 0) || visual.some((clip) => clip.from + clip.durationInFrames > duration * FPS)) {
    docProblems.push("Visual coverage does not match the scene plan.")
  }
  if (docProblems.length) throw new Error(`Timeline QA failed: ${docProblems.join(" ")}`)

  let framePass: Awaited<ReturnType<typeof renderDesignFrames>> | null = null
  let lastRenderError: unknown = null
  for (let iteration = 1; iteration <= QA_MAX_ITERATIONS; iteration++) {
    try {
      framePass = await renderDesignFrames(userId, renderProject, plan)
      console.info(`[motion-chat] render_frames QA pass ${iteration}/${QA_MAX_ITERATIONS}: ${framePass.rendered} frames at ${framePass.times.map((time) => time.toFixed(2)).join(", ")}s`)
      break
    } catch (error) {
      lastRenderError = error
      console.error(`[motion-chat] render_frames QA pass ${iteration}/${QA_MAX_ITERATIONS} failed`, error)
    }
  }
  if (!framePass) {
    const reason = lastRenderError instanceof Error ? lastRenderError.message : String(lastRenderError)
    throw new Error(`Video was built but render_frames QA did not pass after ${QA_MAX_ITERATIONS} attempts: ${reason}`)
  }

  await Promise.all(
    effects.map((media) =>
      publish(projectChannel(project.id), { type: "media", mediaId: media.id }).catch((error: unknown) => {
        console.warn(`[motion-chat] media event publish failed for ${media.id}`, error)
      })
    )
  )

  const sceneLines = plan.scenes.map((scene) => `${scene.start.toFixed(2)}–${scene.end.toFixed(2)}s ${scene.title} · ${scene.accent} · ${scene.motion} · ${scene.sfx}`)
  return {
    reply: `Saya membuat video 9:16 berdurasi ${duration}s dengan ${plan.scenes.length} scene animasi, voiceover ${voice && timings.length ? "yang timing kalimatnya dipakai untuk memotong scene" : "tanpa timing kalimat; scene dibagi rata"}, dan SFX unik di setiap entrance. QA timeline lolos dan render_frames berhasil untuk ${framePass.rendered} frame entrance/tengah/exit; silakan putar preview untuk mengecek hasil visual.`,
    actions: [
      { type: "scene_plan", title: "Rencana scene JSON", description: JSON.stringify(plan) },
      { type: "create_topic_video", title: `Membuat video motion tentang "${spec.title}"`, description: sceneLines.join("\n") },
      { type: "render_frames", title: `QA render_frames lulus (${framePass.rendered} frame)`, description: framePass.times.map((time) => `${time.toFixed(2)}s`).join(", ") },
    ],
  }
}
