import "server-only"

import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"

import { applyAgentEdit } from "@/lib/agent/apply"
import { AgentError, agentUserId, handled, text } from "@/lib/agent/context"
import { syncSceneStarts, type VoiceTiming } from "@/lib/agent/design-kit"
import { resolveProject } from "@/lib/agent/resolve"
import { updateClipOps } from "@/lib/agent/clip-spec"

export function registerAudioSyncTools(server: McpServer) {
  server.registerTool(
    "sync_scenes_to_transcript",
    {
      title: "Snap scene entrances to transcript",
      description:
        "Given a voiceover transcript and scene clip ids in order, returns sentence-end boundaries and snaps visual clip starts and paired SFX entrances to those boundaries. If transcript timings are missing for a boundary, it keeps the scene's planned time.",
      inputSchema: z.object({
        projectId: z.string().min(1).max(64).optional(),
        visualClipIds: z.array(z.string().min(1).max(64)).min(1).max(30).describe("Visual scene clips, in timeline order."),
        sfxClipIds: z.array(z.string().min(1).max(64)).max(30).optional().describe("Optional entrance SFX clip for each corresponding scene."),
        timings: z.array(z.object({ start: z.number().min(0), end: z.number().positive(), duration: z.number().positive().optional(), text: z.string().optional(), type: z.string().optional() })).max(300),
        leadIn: z.number().min(0).max(10).default(1).describe("Voiceover offset in seconds. Default 1s."),
      }),
    },
    handled(async (args: { projectId?: string; visualClipIds: string[]; sfxClipIds?: string[]; timings: VoiceTiming[]; leadIn: number }, ctx) => {
      const userId = agentUserId(ctx)
      const project = await resolveProject(userId, args.projectId)
      const duration = project.durationInFrames / project.fps
      const clipsById = new Map(project.doc.clips.map((clip) => [clip.id, clip]))
      const visuals = args.visualClipIds.map((id) => {
        const clip = clipsById.get(id)
        if (!clip || clip.type === "audio") throw new AgentError(`Visual scene clip "${id}" wasn't found in this project.`)
        return clip
      })
      const sfx = (args.sfxClipIds ?? []).map((id) => {
        const clip = clipsById.get(id)
        if (!clip || clip.type !== "audio") throw new AgentError(`SFX clip "${id}" wasn't found as an audio clip in this project.`)
        return clip
      })
      if (sfx.length && sfx.length !== visuals.length) throw new AgentError("Pass one SFX clip id per visual scene, or omit sfxClipIds.")
      if (sfx.some((clip, index) => sfx.slice(0, index).some((other) => other.type === "audio" && clip.type === "audio" && other.mediaId === clip.mediaId))) {
        throw new AgentError("Each scene must use a unique SFX source; repeating the same source range is not allowed.")
      }

      const starts = syncSceneStarts(visuals.map((clip) => clip.from / project.fps), args.timings, args.leadIn, duration)
      if (starts.some((start, index) => start >= duration || (index > 0 && start <= starts[index - 1]))) {
        throw new AgentError("Transcript timings leave no positive timeline slot for every scene.")
      }
      const changes = visuals.map((clip, index) => {
        const end = starts[index + 1] ?? duration
        return updateClipOps(clip, { at: starts[index], duration: Math.max(1 / project.fps, end - starts[index]) })
      })
      for (let index = 0; index < sfx.length; index++) changes.push(updateClipOps(sfx[index], { at: starts[index] }))
      await applyAgentEdit(userId, project.id, () => changes.flat())

      const boundaries = starts.map((start, index) => `${index + 1}: ${start.toFixed(2)}s${index < args.timings.length ? ` (after sentence ${index})` : ""}`)
      return text(`Synced ${visuals.length} scene entrances${sfx.length ? ` and ${sfx.length} SFX clips` : ""} to the transcript.\n${boundaries.join("\n")}`)
    })
  )
}
