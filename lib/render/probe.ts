import "server-only"

import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { stat } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

export interface ProbeResult {
  valid: boolean
  duration_seconds: number
  total_frames: number
  width: number
  height: number
  fps: number
  video_codec: string
  audio_codec: string
  file_size_bytes: number
  file_path: string
}

/**
 * Mendapatkan executable path ffmpeg melalui imageio_ffmpeg Python helper atau system ffmpeg.
 */
async function getFfmpegPath(): Promise<string> {
  try {
    const { stdout } = await execFileAsync("python", [
      "-c",
      "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())",
    ])
    const p = stdout.trim()
    if (p && existsSync(p)) return p
  } catch {
    // fallback to PATH
  }
  return "ffmpeg"
}

/**
 * Tool probe_export:
 * Menginspeksi file video MP4 hasil export dan mengembalikan:
 * durasi, jumlah frame, resolusi (width x height), video & audio codec, fps, dan ukuran file.
 */
export async function probeVideoFile(filePathOrUrl: string): Promise<ProbeResult> {
  let localPath = filePathOrUrl

  // Jika URL lokal seperti /exports/xyz.mp4
  if (localPath.startsWith("/exports/")) {
    localPath = path.join(process.cwd(), "public", localPath)
  }

  if (!existsSync(localPath)) {
    throw new Error(`File video tidak ditemukan di: ${localPath}`)
  }

  const fileStats = await stat(localPath)
  const ffmpegExe = await getFfmpegPath()

  let stderr = ""
  try {
    // ffmpeg -i selalu keluar dengan stderr berisi metadata
    await execFileAsync(ffmpegExe, ["-i", localPath], { timeout: 15000 })
  } catch (err: any) {
    stderr = err.stderr || ""
  }

  // Parse Duration
  let durationSec = 0
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/)
  if (durMatch) {
    const [, h, m, s] = durMatch
    durationSec = Number((parseFloat(h) * 3600 + parseFloat(m) * 60 + parseFloat(s)).toFixed(2))
  }

  // Parse Video Stream (resolution, codec, fps)
  let width = 0
  let height = 0
  let videoCodec = "unknown"
  let fps = 30

  const videoMatch = stderr.match(/Stream #\d+:\d+.*Video:\s*([a-zA-Z0-9_-]+)[^,]*,.*?(\d{2,5})x(\d{2,5})/)
  if (videoMatch) {
    videoCodec = videoMatch[1].toLowerCase()
    width = parseInt(videoMatch[2], 10)
    height = parseInt(videoMatch[3], 10)
  }

  const fpsMatch = stderr.match(/(\d+(?:\.\d+)?)\s*fps/)
  if (fpsMatch) {
    fps = Math.round(parseFloat(fpsMatch[1]))
  }

  // Parse Audio Stream
  let audioCodec = "unknown"
  const audioMatch = stderr.match(/Stream #\d+:\d+.*Audio:\s*([a-zA-Z0-9_-]+)/)
  if (audioMatch) {
    audioCodec = audioMatch[1].toLowerCase()
  }

  const totalFrames = Math.round(durationSec * fps)

  return {
    valid: durationSec > 0 && width > 0,
    duration_seconds: durationSec,
    total_frames: totalFrames,
    width,
    height,
    fps,
    video_codec: videoCodec,
    audio_codec: audioCodec,
    file_size_bytes: fileStats.size,
    file_path: localPath,
  }
}
