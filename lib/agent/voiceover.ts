import "server-only"

import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

import { uploadBytes } from "@/lib/agent/imagekit-upload"
import { createMedia } from "@/lib/media"
import { projectChannel, publish } from "@/lib/realtime/bus"

const execFileAsync = promisify(execFile)

export interface TimingItem {
  type: string
  text: string
  start: number
  end: number
  duration: number
}

export interface VoiceoverOptions {
  text: string
  voice?: string
  rate?: string
  pitch?: string
  volume?: string
  maxSeconds?: number
  provider?: "auto" | "gemini" | "edge"
  projectId: string
  userId: string
}

export interface VoiceoverResult {
  file: string
  durasi_detik: number
  voice: string
  rate: string
  provider?: string
  timing: TimingItem[]
  mediaId: string
  url: string
  durationSec: number
  durationFrames: number
  subtitles?: string | null
}

export interface VoiceInfo {
  name: string
  gender: string
  locale: string
  friendlyName: string
  alias?: string
}

/**
 * Runs scripts/voiceover.py to generate neural voiceover via Google Studio (Gemini TTS) as primary
 * with automatic fallback to Microsoft Edge-TTS, saves to public/media/, uploads to ImageKit,
 * creates a media record, and announces it to the project.
 */
export async function createVoiceover(options: VoiceoverOptions): Promise<VoiceoverResult> {
  const {
    text,
    voice = "id-ID-ArdiNeural",
    rate = "+0%",
    pitch = "+0Hz",
    volume = "+0%",
    maxSeconds,
    provider = "auto",
    projectId,
    userId,
  } = options

  const timestamp = Date.now()
  const fileName = `vo_${timestamp}.mp3`
  const publicMediaDir = path.join(process.cwd(), "public", "media")
  const outPath = path.join(publicMediaDir, fileName)
  const scriptPath = path.join(process.cwd(), "scripts", "voiceover.py")

  const args = [
    scriptPath,
    "-t", text,
    "-v", voice,
    "-r", rate,
    "-p", pitch,
    "--vol", volume,
    "-o", outPath,
    "--provider", provider,
    "--subtitles",
    "--json",
  ]

  if (maxSeconds && maxSeconds > 0) {
    args.push("-m", String(maxSeconds))
  }

  // Jika GEMINI_API_KEY disetel di process.env
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
  if (geminiKey) {
    args.push("--gemini-api-key", geminiKey)
  }

  // Run voiceover script
  const { stdout } = await execFileAsync("python", args, {
    cwd: process.cwd(),
    timeout: 35000,
  })

  // Parse JSON output
  const jsonMatch = stdout.match(/\{[\s\S]*\}/)
  if (!jsonMatch) {
    throw new Error(`Voiceover script output invalid: ${stdout}`)
  }

  const result = JSON.parse(jsonMatch[0])
  if (result.status !== "success") {
    throw new Error(result.message || "Failed to generate voiceover")
  }

  const durationSec = result.durasi_detik ?? result.duration_seconds ?? 3.0
  const durationFrames = result.duration_frames ?? Math.round(durationSec * 30)
  const timing: TimingItem[] = result.timing ?? []
  const generatedFilePath = result.file && existsSync(result.file) ? result.file : outPath

  // Read subtitles if generated
  let subtitlesContent: string | null = null
  if (result.subtitles_path && existsSync(result.subtitles_path)) {
    try {
      subtitlesContent = await readFile(result.subtitles_path, "utf-8")
    } catch {
      // ignore subtitle read error
    }
  }

  // Upload to ImageKit and create media record
  const mediaName = `Voiceover · ${result.voice || voice} (${durationSec}s)`
  const fileBytes = await readFile(generatedFilePath)
  const input = await uploadBytes(fileBytes, mediaName, userId, projectId)
  if (input.kind !== "audio") throw new Error(`Voiceover file wasn't recognised as audio by ImageKit.`)

  const createdMedia = await createMedia(userId, projectId, input)

  // Inform project editors of new media
  await publish(projectChannel(projectId), { type: "media", mediaId: createdMedia.id })

  return {
    file: generatedFilePath,
    durasi_detik: durationSec,
    voice: result.voice,
    rate: result.rate ?? rate,
    provider: result.provider ?? "tts",
    timing,
    mediaId: createdMedia.id,
    url: input.url,
    durationSec,
    durationFrames,
    subtitles: subtitlesContent,
  }
}

/**
 * Lists available voices (Google Gemini + Edge-TTS) with filter.
 */
export async function listVoices(filter?: string): Promise<VoiceInfo[]> {
  const scriptPath = path.join(process.cwd(), "scripts", "voiceover.py")
  const args = [scriptPath, "--list-voices-json"]
  if (filter) args.push(filter)

  const { stdout } = await execFileAsync("python", args, {
    cwd: process.cwd(),
    timeout: 15000,
  })

  const jsonMatch = stdout.match(/\[[\s\S]*\]/)
  if (!jsonMatch) {
    return []
  }

  return JSON.parse(jsonMatch[0]) as VoiceInfo[]
}
