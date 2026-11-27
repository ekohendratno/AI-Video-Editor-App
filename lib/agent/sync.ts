import "server-only"

import { applyAgentEdit } from "@/lib/agent/apply"
import { resolveProject } from "@/lib/agent/resolve"
import type { TimingItem } from "@/lib/agent/voiceover"
import { FPS } from "@/lib/project/formats"
import type { Clip } from "@/lib/project/schema"

export interface SyncToVoiceoverOptions {
  projectId: string
  userId: string
  voiceoverClipId?: string
  timings?: TimingItem[]
  leadIn?: number // Default: 1.0 detik pembuka
  leadOut?: number // Default: 1.5 detik penutup
}

export interface SyncResult {
  status: "success" | "error"
  projectDurationSec: number
  totalFrames: number
  voiceoverStartSec: number
  voiceoverDurationSec: number
  shiftedClipsCount: number
  message: string
}

/**
 * Tool sync_to_voiceover:
 * Geser klip teks, code clip, dan efek suara agar mengikuti timing kalimat voiceover;
 * atur durasi proyek = durasi suara + 1 dtk pembuka + 1.5 dtk penutup.
 */
export async function syncToVoiceover(options: SyncToVoiceoverOptions): Promise<SyncResult> {
  const { projectId, userId, leadIn = 1.0, leadOut = 1.5 } = options
  const project = await resolveProject(userId, projectId)
  const fps = project.fps || FPS

  // 1. Cari klip voiceover
  const clips = project.doc.clips || []
  let voClip: Clip | undefined
  if (options.voiceoverClipId) {
    voClip = clips.find((c) => c.id === options.voiceoverClipId)
  }
  if (!voClip) {
    voClip = clips.find((c) => c.type === "audio" && c.name.toLowerCase().includes("voiceover"))
  }
  if (!voClip) {
    voClip = clips.find((c) => c.type === "audio")
  }

  if (!voClip) {
    throw new Error("Tidak ada klip audio voiceover yang ditemukan di timeline proyek ini.")
  }

  const voDurationSec = voClip.durationInFrames / fps
  const voStartSec = leadIn
  const totalProjectDurationSec = Number((leadIn + voDurationSec + leadOut).toFixed(2))
  const totalProjectFrames = Math.ceil(totalProjectDurationSec * fps)

  let shiftedCount = 0

  await applyAgentEdit(userId, project.id, (state) => {
    const ops: any[] = []

    // 1. Atur durasi proyek = durasi suara + 1 dtk pembuka + 1.5 dtk penutup
    ops.push({
      type: "updateProject",
      patch: { durationInFrames: totalProjectFrames },
    })

    // 2. Posisikan klip voiceover pada detik pembuka (default 1.0 detik)
    const voStartFrames = Math.round(voStartSec * fps)
    ops.push({
      type: "updateClip",
      clipId: voClip.id,
      patch: { from: voStartFrames },
    })

    // 3. Perpanjang klip background (jika ada) hingga akhir durasi proyek
    const bgClips = state.doc.clips.filter((c) =>
      c.id !== voClip.id && (c.name.toLowerCase().includes("background") || c.name.toLowerCase().includes("gradient"))
    )
    for (const bg of bgClips) {
      ops.push({
        type: "updateClip",
        clipId: bg.id,
        patch: { from: 0, durationInFrames: totalProjectFrames },
      })
    }

    // 4. Pisahkan visual clips (teks & code) dan SFX
    const contentClips = state.doc.clips.filter(
      (c) =>
        c.id !== voClip.id &&
        !bgClips.some((bg) => bg.id === c.id) &&
        (c.type === "text" || c.type === "code" || c.type === "image" || c.type === "video")
    )

    const sfxClips = state.doc.clips.filter(
      (c) => c.id !== voClip.id && c.type === "audio" && c.name.toLowerCase().includes("sfx")
    )

    // Urutkan klip konten berdasarkan urutan kemunculan sebelumnya
    contentClips.sort((a, b) => a.from - b.from)

    // Jika ada timings kalimat voiceover
    const timings = options.timings || []
    if (timings.length > 0 && contentClips.length > 0) {
      // Judul pembuka (jika ada) ditaruh di awal 0 - (voStartSec + first sentence start)
      let contentIdx = 0

      // Jika klip pertama adalah judul/hook pembuka
      const firstClip = contentClips[0]
      const isHookOrTitle =
        firstClip.name.toLowerCase().includes("judul") ||
        firstClip.name.toLowerCase().includes("hook") ||
        firstClip.name.toLowerCase().includes("fakta unik") ||
        firstClip.from < Math.round(voStartSec * fps)

      if (isHookOrTitle && timings.length > 0) {
        const titleDur = Math.max(1.5, voStartSec + (timings[0]?.start ?? 0) + (timings[0]?.duration ?? 2.5))
        ops.push({
          type: "updateClip",
          clipId: firstClip.id,
          patch: {
            from: 0,
            durationInFrames: Math.round(titleDur * fps),
          },
        })
        contentIdx = 1
        shiftedCount++
      }

      // Petakan kalimat berikutnya ke klip fakta / konten
      for (let tIdx = 0; tIdx < timings.length && contentIdx < contentClips.length; tIdx++) {
        const item = timings[tIdx]
        const clip = contentClips[contentIdx]
        const clipStartSec = voStartSec + item.start
        const clipDurSec = Math.max(1.0, item.duration)

        ops.push({
          type: "updateClip",
          clipId: clip.id,
          patch: {
            from: Math.round(clipStartSec * fps),
            durationInFrames: Math.round(clipDurSec * fps),
          },
        })

        // Jika ada SFX yang sesuai, sinkronkan ke awal kalimat
        if (sfxClips[contentIdx]) {
          ops.push({
            type: "updateClip",
            clipId: sfxClips[contentIdx].id,
            patch: {
              from: Math.round(clipStartSec * fps),
            },
          })
        }

        contentIdx++
        shiftedCount++
      }
    } else if (contentClips.length > 0) {
      // Jika tidak ada array timing terinci: bagi rata klip konten di sepanjang durasi voiceover
      const slotDurSec = voDurationSec / contentClips.length
      contentClips.forEach((clip, idx) => {
        const startSec = voStartSec + idx * slotDurSec
        ops.push({
          type: "updateClip",
          clipId: clip.id,
          patch: {
            from: Math.round(startSec * fps),
            durationInFrames: Math.max(15, Math.round(slotDurSec * fps)),
          },
        })
        shiftedCount++
      })
    }

    // 5. Geser klip penutup/outro (seperti konfeti) ke 1.5 detik penutup
    const outroClips = state.doc.clips.filter(
      (c) =>
        c.name.toLowerCase().includes("konfeti") ||
        c.name.toLowerCase().includes("penutup") ||
        c.name.toLowerCase().includes("outro")
    )
    for (const outro of outroClips) {
      const outroStartSec = voStartSec + voDurationSec - 0.5
      ops.push({
        type: "updateClip",
        clipId: outro.id,
        patch: {
          from: Math.round(outroStartSec * fps),
          durationInFrames: Math.round((leadOut + 0.5) * fps),
        },
      })
      shiftedCount++
    }

    return ops
  })

  return {
    status: "success",
    projectDurationSec: totalProjectDurationSec,
    totalFrames: totalProjectFrames,
    voiceoverStartSec: voStartSec,
    voiceoverDurationSec: voDurationSec,
    shiftedClipsCount: shiftedCount,
    message: `Klip berhasil disinkronkan ke voiceover. Durasi proyek disesuaikan menjadi ${totalProjectDurationSec} detik (${leadIn}s pembuka + ${voDurationSec}s suara + ${leadOut}s penutup).`,
  }
}
