import "server-only"

import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"

import { agentUserId, handled, text } from "@/lib/agent/context"
import { resolveProject } from "@/lib/agent/resolve"
import { syncToVoiceover } from "@/lib/agent/sync"
import { listVoices } from "@/lib/agent/voiceover"
import { renderVideoLocally } from "@/lib/render/local-render"
import type { LocalExportPayload } from "@/lib/render/local-render"
import { probeVideoFile } from "@/lib/render/probe"

export function registerExportTools(server: McpServer) {
  server.registerTool(
    "list_voices",
    {
      title: "List available TTS voices",
      description:
        "Returns the available Microsoft Edge-TTS voices. Optionally filter by language/locale (e.g. 'id-ID', 'en-US').",
      inputSchema: z.object({
        filter: z.string().optional().describe("Optional language or locale filter, e.g. 'id-ID' or 'english'."),
      }),
      annotations: { readOnlyHint: true },
    },
    handled(async (args: { filter?: string }) => {
      const voices = await listVoices(args.filter)
      if (voices.length === 0) return text("No voices found" + (args.filter ? ` matching "${args.filter}"` : "") + ".")
      const lines = voices.map(
        (v) => `- \`${v.name}\` ${v.friendlyName} (${v.gender}, ${v.locale})${v.alias ? ` alias: ${v.alias}` : ""}`
      )
      return text(`## Available Voices (${voices.length})\n${lines.join("\n")}`)
    })
  )

  server.registerTool(
    "sync_to_voiceover",
    {
      title: "Sync clips to voiceover timing",
      description:
        "Shifts text, code, and SFX clips on the timeline to follow voiceover sentence timings. " +
        "Sets project duration = voiceover duration + leadIn + leadOut.",
      inputSchema: z.object({
        projectId: z.string().min(1).max(64).optional().describe("Defaults to the project open in the editor."),
        voiceoverClipId: z.string().optional().describe("Id of the voiceover audio clip. Auto-detected if omitted."),
        timings: z
          .array(
            z.object({
              type: z.string(),
              text: z.string(),
              start: z.number(),
              end: z.number(),
              duration: z.number(),
            })
          )
          .optional()
          .describe("Per-sentence timing array from generate_voiceover. If omitted, clips are spread evenly."),
        leadIn: z.number().min(0).max(10).optional().describe("Opening padding in seconds before voiceover starts. Default 1.0."),
        leadOut: z.number().min(0).max(10).optional().describe("Closing padding in seconds after voiceover ends. Default 1.5."),
      }),
    },
    handled(
      async (
        args: {
          projectId?: string
          voiceoverClipId?: string
          timings?: { type: string; text: string; start: number; end: number; duration: number }[]
          leadIn?: number
          leadOut?: number
        },
        ctx
      ) => {
        const userId = agentUserId(ctx)
        const project = await resolveProject(userId, args.projectId)
        const result = await syncToVoiceover({
          projectId: project.id,
          userId,
          voiceoverClipId: args.voiceoverClipId,
          timings: args.timings,
          leadIn: args.leadIn,
          leadOut: args.leadOut,
        })
        return text(
          `${result.message}\n\n` +
            `Duration: ${result.projectDurationSec}s (${result.totalFrames} frames)\n` +
            `Voiceover starts at: ${result.voiceoverStartSec}s\n` +
            `Clips shifted: ${result.shiftedClipsCount}`
        )
      }
    )
  )

  server.registerTool(
    "export_video",
    {
      title: "Export project as MP4",
      description:
        "Renders the current project as an MP4 video file (H.264 + AAC, 30 fps) locally. " +
        "Returns the file path and URL once complete. This can take a while for longer projects.",
      inputSchema: z.object({
        projectId: z.string().min(1).max(64).optional().describe("Defaults to the project open in the editor."),
      }),
    },
    handled(async (args: { projectId?: string }, ctx) => {
      const userId = agentUserId(ctx)
      const project = await resolveProject(userId, args.projectId)
      const exportId = crypto.randomUUID()

      const payload: LocalExportPayload = {
        exportId,
        projectId: project.id,
        projectName: project.name ?? "Untitled",
        userId,
        doc: project.doc,
        width: project.width,
        height: project.height,
        fps: project.fps ?? 30,
        durationInFrames: project.durationInFrames,
      }

      const result = await renderVideoLocally(payload)

      return text(
        `## Export Complete\n` +
          `- **File:** ${result.filePath}\n` +
          `- **URL:** ${result.url}\n` +
          `- **Duration:** ${result.durationSeconds}s (${result.durationInFrames} frames)\n` +
          `- **Resolution:** ${result.width}×${result.height} @ ${result.fps} fps\n` +
          `- **Size:** ${(result.fileSizeBytes / 1024 / 1024).toFixed(2)} MB`
      )
    })
  )

  server.registerTool(
    "probe_export",
    {
      title: "Inspect an exported video file",
      description:
        "Probes an exported MP4 file and returns its metadata: duration, frame count, resolution, " +
        "codecs, fps, and file size. Accepts a file path or a /exports/... URL.",
      inputSchema: z.object({
        filePath: z.string().min(1).describe("Path to the exported MP4 file, or a /exports/... URL."),
      }),
    },
    handled(async (args: { filePath: string }) => {
      const result = await probeVideoFile(args.filePath)
      return text(
        `## Video Probe\n` +
          `- **Valid:** ${result.valid ? "Yes" : "No"}\n` +
          `- **Duration:** ${result.duration_seconds}s (${result.total_frames} frames)\n` +
          `- **Resolution:** ${result.width}×${result.height} @ ${result.fps} fps\n` +
          `- **Video codec:** ${result.video_codec}\n` +
          `- **Audio codec:** ${result.audio_codec}\n` +
          `- **File size:** ${(result.file_size_bytes / 1024 / 1024).toFixed(2)} MB\n` +
          `- **Path:** ${result.file_path}`
      )
    })
  )
}
