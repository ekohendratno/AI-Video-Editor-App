import "server-only"

import { readFile } from "node:fs/promises"
import path from "node:path"

import { applyAgentEdit } from "@/lib/agent/apply"
import { addClipOps, updateClipOps } from "@/lib/agent/clip-spec"
import { createDesignedTopicVideo } from "@/lib/agent/topic-video"
import { topicSpecForRequest } from "@/lib/agent/topic-video-content"
import { createVoiceover } from "@/lib/agent/voiceover"
import { syncToVoiceover } from "@/lib/agent/sync"
import { findBuiltinElement } from "@/lib/elements/builtin"
import { uploadBytes } from "@/lib/agent/imagekit-upload"
import { createMedia, listMedia } from "@/lib/media"
import { FPS } from "@/lib/project/formats"
import { MOTIONS, type Clip } from "@/lib/project/schema"
import { findSoundEffect, SOUND_EFFECTS } from "@/lib/sfx"
import type { ProjectWithDoc } from "@/types/project"

export interface ChatMessage {
  role: "user" | "assistant" | "system"
  content: string
  actions?: Array<{
    type: string
    title: string
    description?: string
  }>
}

export interface ChatEngineOptions {
  projectId: string
  userId: string
  project: ProjectWithDoc
  message: string
  history: ChatMessage[]
  apiKey?: string
  provider?: "local" | "anthropic" | "openai" | "gemini" | "auto"
}

export interface ChatEngineResult {
  reply: string
  actions: Array<{
    type: string
    title: string
    description?: string
  }>
}

const COLOR_MAP: Record<string, string> = {
  kuning: "#FACC15",
  emas: "#FACC15",
  gold: "#FACC15",
  merah: "#EF4444",
  red: "#EF4444",
  biru: "#3B82F6",
  blue: "#3B82F6",
  hijau: "#10B981",
  green: "#10B981",
  putih: "#FFFFFF",
  white: "#FFFFFF",
  hitam: "#000000",
  black: "#000000",
  ungu: "#A855F7",
  purple: "#A855F7",
  orange: "#F97316",
  oranye: "#F97316",
  pink: "#EC4899",
  toska: "#06B6D4",
  cyan: "#06B6D4",
}

function findMatchingClip(clips: Clip[], query: string): Clip | null {
  const q = query.toLowerCase().trim()
  if (!q) return null

  // 1. Match ID
  let match = clips.find((c) => c.id.toLowerCase() === q)
  if (match) return match

  // 2. Match Name exactly or substring
  match = clips.find((c) => c.name.toLowerCase() === q)
  if (match) return match

  match = clips.find((c) => c.name.toLowerCase().includes(q))
  if (match) return match

  // 3. Match text in text clips
  match = clips.find((c) => c.type === "text" && c.text.toLowerCase().includes(q))
  if (match) return match

  // 4. Match key word
  const words = q.split(/\s+/).filter((w) => w.length > 2 && !["klip", "clip", "teks", "text", "judul"].includes(w))
  if (words.length > 0) {
    match = clips.find((c) => {
      const name = c.name.toLowerCase()
      const text = c.type === "text" ? c.text.toLowerCase() : ""
      return words.some((w) => name.includes(w) || text.includes(w))
    })
  }

  return match || null
}

/**
 * Executes smart intent parser that can inspect, edit, delete, split, and create
 * clips on the live timeline!
 */
export async function executeLocalChat(
  userId: string,
  project: ProjectWithDoc,
  userMessage: string
): Promise<ChatEngineResult> {
  const textLower = userMessage.toLowerCase().trim()
  const actions: ChatEngineResult["actions"] = []
  const clips = project.doc.clips || []
  const tracks = project.doc.tracks || []
  const durationSec = project.durationInFrames / project.fps
  const replacementMatch = userMessage.match(/^\s*(?:ganti|replace)\s+timeline\s*:\s*([\s\S]+)$/i)
  const topicRequest = replacementMatch?.[1] ?? userMessage
  const topicSpec = topicSpecForRequest(topicRequest)
  if (topicSpec) {
    if (clips.length > 0 && !replacementMatch) {
      return {
        reply: `Timeline proyek ini sudah berisi ${clips.length} klip. Membuat video topik akan mengganti semua klip tersebut. Untuk melanjutkan, kirim ulang permintaan dengan format: "Ganti timeline: ${userMessage}".`,
        actions: [],
      }
    }
    return createDesignedTopicVideo(userId, project, topicSpec)
  }

  // =========================================================================
  // 1. INTENT: Cek Isi Proyek / Status / Review Timeline ("coba cek apa yang ada disini")
  // =========================================================================
  if (
    textLower.includes("cek") ||
    textLower.includes("apa yang ada") ||
    textLower.includes("ada apa") ||
    textLower.includes("lihat") ||
    textLower.includes("isi proyek") ||
    textLower.includes("isi timeline") ||
    textLower.includes("daftar klip") ||
    textLower.includes("status") ||
    textLower.includes("review") ||
    textLower.includes("analisis") ||
    textLower === "halo" ||
    textLower === "hi"
  ) {
    const clipLines = clips
      .sort((a, b) => a.from - b.from)
      .slice(0, 15) // limit to top 15 for readability
      .map((c, i) => {
        const fromSec = (c.from / project.fps).toFixed(1)
        const toSec = ((c.from + c.durationInFrames) / project.fps).toFixed(1)
        const content = c.type === "text" ? `· "${c.text.replace(/\n/g, " ").slice(0, 35)}${c.text.length > 35 ? "..." : ""}"` : ""
        return `${i + 1}. **[${c.type.toUpperCase()}]** \`${c.name}\` (${fromSec}s - ${toSec}s) ${content}`
      })

    const moreText = clips.length > 15 ? `\n*...dan ${clips.length - 15} klip lainnya.*` : ""

    const reply = `📊 **Informasi Proyek: "${project.name}"**

* **Format**: \`${project.format}\` (${project.width}×${project.height} px)
* **Durasi Total**: **${durationSec} detik** (${project.durationInFrames} frame @${project.fps} FPS)
* **Track Aktif**: ${tracks.length} track
* **Jumlah Klip**: ${clips.length} klip

---
🎬 **Daftar Klip di Timeline:**
${clipLines.length > 0 ? clipLines.join("\n") + moreText : "_Timeline masih kosong._"}

---
✨ **Aksi yang bisa saya jalankan untuk Anda:**
1. ✏️ **Edit Teks**: *"Ganti teks 'FAKTA UNIK SIPUT' jadi 'SIPUT AJAIB'"*
2. 🎨 **Ubah Warna/Animasi**: *"Ubah warna teks Fakta jadi kuning"* atau *"Ganti animasi jadi pop"*
3. ⏱️ **Pindah/Geser Posisi**: *"Geser klip 'Konfeti' ke detik ke-20"*
4. 🗑️ **Hapus Klip**: *"Hapus klip 'Gigi siput'"*
5. 🎙️ **Tambah Voiceover**: *"Buat voiceover: Halo semuanya suara gadis"*
6. 🎵 **Tambah Sound Effect**: *"Tambah sound effect whoosh di detik 0"*
7. 🚀 **Buat Video Baru**: *"Buat video ucapan ulang tahun eko 10 detik"*`

    return { reply, actions }
  }

  // =========================================================================
  // 2. INTENT: Edit / Ganti Teks Klip Tertentu
  // Contoh: "ganti teks 'Fakta Unik' jadi 'Fakta Menarik'", "ubah tulisan ... menjadi ..."
  // =========================================================================
  const editMatch = userMessage.match(/(?:ganti|ubah|edit|replace)\s+(?:teks|tulisan|kata|judul)?\s*["'“]?([^"'”\n]+?)["'”]?\s+(?:jadi|menjadi|ke|with)\s*["'“]?([^"'”\n]+)["'”]?/i)
  if (editMatch && editMatch[1] && editMatch[2] && !textLower.includes("durasi") && !textLower.includes("warna") && !textLower.includes("animasi")) {
    const targetQuery = editMatch[1].trim()
    const newText = editMatch[2].trim()

    const targetClip = findMatchingClip(clips, targetQuery)
    if (!targetClip) {
      return {
        reply: `⚠️ Saya tidak menemukan klip yang cocok dengan pencarian *"__${targetQuery}__"*. Silakan ketik *"cek apa yang ada disini"* untuk melihat daftar nama klip yang ada.`,
        actions: [],
      }
    }

    await applyAgentEdit(userId, project.id, () => {
      if (targetClip.type === "text") {
        return updateClipOps(targetClip, { text: newText, name: newText.slice(0, 30) })
      } else {
        return updateClipOps(targetClip, { name: newText.slice(0, 30) })
      }
    })

    actions.push({
      type: "update_clip",
      title: `Mengubah teks klip "${targetClip.name}"`,
      description: `Menjadi: "${newText}"`,
    })

    return {
      reply: `✅ **Teks Klip Berhasil Diubah!**\n\nKlip **\`${targetClip.name}\`** kini telah diubah teksnya menjadi:\n> **"${newText}"**\n\nPerubahan sudah langsung tampil di preview video.`,
      actions,
    }
  }

  // =========================================================================
  // 3. INTENT: Ubah Warna Teks Klip
  // Contoh: "ubah warna teks Fakta jadi kuning", "ganti warna judul jadi merah"
  // =========================================================================
  if (textLower.includes("warna") || textLower.includes("color")) {
    let targetColor: string | null = null
    for (const [colName, colHex] of Object.entries(COLOR_MAP)) {
      if (textLower.includes(colName)) {
        targetColor = colHex
        break
      }
    }

    if (targetColor) {
      // Cari klip yang dituju
      const queryPart = userMessage.replace(/(?:ubah|ganti|jadikan|warna|color|jadi|menjadi|ke)/gi, "").trim()
      let targetClip = findMatchingClip(clips, queryPart)
      if (!targetClip) {
        // Fallback ke text clip pertama jika tidak spesifik
        targetClip = clips.find((c) => c.type === "text") || null
      }

      if (targetClip) {
        await applyAgentEdit(userId, project.id, () => updateClipOps(targetClip, { color: targetColor! }))
        actions.push({
          type: "update_color",
          title: `Mengubah warna klip "${targetClip.name}"`,
          description: `Warna baru: ${targetColor}`,
        })
        return {
          reply: `🎨 **Warna Klip Berhasil Diubah!**\n\nKlip **\`${targetClip.name}\`** sekarang menggunakan warna **${targetColor}**.`,
          actions,
        }
      }
    }
  }

  // =========================================================================
  // 4. INTENT: Ubah Animasi Masuk / Keluar (Motions)
  // Contoh: "ganti animasi judul jadi pop", "ubah animasi Fakta jadi rise"
  // =========================================================================
  if (textLower.includes("animasi") || textLower.includes("motion") || textLower.includes("efek masuk")) {
    let chosenMotion: (typeof MOTIONS)[number] | null = null
    for (const m of MOTIONS) {
      if (textLower.includes(m)) {
        chosenMotion = m
        break
      }
    }
    if (textLower.includes("naik")) chosenMotion = "rise"
    if (textLower.includes("geser")) chosenMotion = "wipe"
    if (textLower.includes("muncul")) chosenMotion = "pop"

    if (chosenMotion) {
      const queryPart = userMessage.replace(/(?:ubah|ganti|jadikan|animasi|motion|jadi|menjadi|ke|efek|masuk)/gi, "").trim()
      const targetClip = findMatchingClip(clips, queryPart) || clips.find((c) => c.type === "text") || null

      if (targetClip) {
        await applyAgentEdit(userId, project.id, () => updateClipOps(targetClip, { animateIn: chosenMotion! }))
        actions.push({
          type: "update_motion",
          title: `Animasi klip "${targetClip.name}" diubah ke "${chosenMotion}"`,
        })
        return {
          reply: `✨ **Animasi Masuk Berhasil Diubah!**\n\nKlip **\`${targetClip.name}\`** kini menggunakan animasi **"${chosenMotion}"**.`,
          actions,
        }
      }
    }
  }

  // =========================================================================
  // 5. INTENT: Hapus Klip Tertentu / Bersihkan Timeline
  // Contoh: "hapus klip konfeti", "hapus teks Gigi siput", "hapus semua klip"
  // =========================================================================
  if (textLower.includes("hapus") || textLower.includes("delete") || textLower.includes("remove") || textLower.includes("buang")) {
    if (textLower.includes("semua") || textLower.includes("timeline") || textLower.includes("bersihkan")) {
      await applyAgentEdit(userId, project.id, (state) => state.doc.clips.map((c) => ({ type: "removeClip" as const, clipId: c.id })))
      actions.push({ type: "clear_timeline", title: "Menghapus semua klip dari timeline" })
      return {
        reply: `🗑️ **Timeline Berhasil Dibersihkan!**\n\nSemua klip telah dihapus dari proyek ini.`,
        actions,
      }
    }

    const queryPart = userMessage.replace(/(?:hapus|delete|remove|buang|klip|clip|teks|text)/gi, "").trim()
    const targetClip = findMatchingClip(clips, queryPart)
    if (targetClip) {
      await applyAgentEdit(userId, project.id, () => [{ type: "removeClip", clipId: targetClip.id }])
      actions.push({
        type: "remove_clip",
        title: `Menghapus klip "${targetClip.name}"`,
      })
      return {
        reply: `🗑️ **Klip Berhasil Dihapus!**\n\nKlip **\`${targetClip.name}\`** (${targetClip.type}) telah dihapus dari timeline.`,
        actions,
      }
    } else if (queryPart) {
      return {
        reply: `⚠️ Klip dengan kata kunci *"__${queryPart}__"* tidak ditemukan. Ketik *"cek apa yang ada disini"* untuk melihat daftar nama klip.`,
        actions: [],
      }
    }
  }

  // =========================================================================
  // 6. INTENT: Geser / Pindahkan Posisi Klip ke Detik Tertentu
  // Contoh: "geser klip konfeti ke detik ke 15", "pindahkan teks Fakta ke detik 2"
  // =========================================================================
  if (textLower.includes("geser") || textLower.includes("pindah") || textLower.includes("move")) {
    const secMatch = userMessage.match(/(\d+(?:\.\d+)?)\s*(?:detik|s|sec)/i)
    if (secMatch && secMatch[1]) {
      const targetSec = parseFloat(secMatch[1])
      const queryPart = userMessage.replace(/(?:geser|pindahkan|pindah|move|klip|clip|ke|detik|s|sec|\d+)/gi, "").trim()
      const targetClip = findMatchingClip(clips, queryPart)

      if (targetClip) {
        await applyAgentEdit(userId, project.id, () => updateClipOps(targetClip, { at: targetSec }))
        actions.push({
          type: "move_clip",
          title: `Memindahkan "${targetClip.name}" ke ${targetSec}s`,
        })
        return {
          reply: `⏱️ **Klip Berhasil Dipindahkan!**\n\nKlip **\`${targetClip.name}\`** sekarang mulai pada detik **${targetSec}s**.`,
          actions,
        }
      }
    }
  }

  // =========================================================================
  // 7. INTENT: Tambah Sound Effect (SFX)
  // Contoh: "tambah sound effect whoosh", "tambah sfx pop di detik 3"
  // =========================================================================
  if (textLower.includes("sfx") || textLower.includes("sound effect") || textLower.includes("efek suara") || textLower.includes("suara whoosh")) {
    let effectId = "whoosh"
    for (const ef of SOUND_EFFECTS) {
      if (textLower.includes(ef.id) || textLower.includes(ef.name.toLowerCase())) {
        effectId = ef.id
        break
      }
    }
    const effect = findSoundEffect(effectId) || SOUND_EFFECTS[0]
    let atSec = 0
    const secMatch = userMessage.match(/(\d+(?:\.\d+)?)\s*(?:detik|s|sec)/i)
    if (secMatch && secMatch[1]) atSec = parseFloat(secMatch[1])

    try {
      const sfxFilePath = path.join(process.cwd(), "public", "sfx", effect.file)
      const sfxName = `sfx · ${effect.name}${path.extname(effect.file)}`

      // Create media if not exists
      const existingMedia = (await listMedia(project.id)).find((m) => m.name === sfxName)
      const sfxMedia =
        existingMedia ??
        (await createMedia(
          userId,
          project.id,
          await uploadBytes(await readFile(sfxFilePath), sfxName, userId, project.id)
        ))
      const mediaId = sfxMedia.id

      await applyAgentEdit(userId, project.id, (state) => {
        const { ops } = addClipOps(
          state,
          {
            kind: "media",
            mediaId,
            at: atSec,
            duration: effect.length,
            volume: 0.8,
            track: "auto",
          },
          {
            width: project.width,
            height: project.height,
            newId: () => crypto.randomUUID(),
            media: sfxMedia,
          }
        )
        return ops
      })

      actions.push({
        type: "add_sfx",
        title: `Menambahkan Sound Effect "${effect.name}"`,
        description: `Posisi: ${atSec}s · Durasi: ${effect.length}s`,
      })

      return {
        reply: `🎵 **Sound Effect Berhasil Ditambahkan!**\n\n* **Nama Efek**: \`${effect.name}\`\n* **Posisi Mulai**: Detik ke-${atSec}\n* **Durasi**: ${effect.length} detik`,
        actions,
      }
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err)
      return { reply: `⚠️ Gagal menambahkan sound effect: ${reason}`, actions: [] }
    }
  }

  // =========================================================================
  // 8. INTENT: Voiceover Khusus (Edge-TTS Offline)
  // =========================================================================
  if (
    textLower.includes("voiceover") ||
    textLower.includes("suara narasi") ||
    textLower.includes("narasi") ||
    textLower.includes("dubbing")
  ) {
    let speechText = userMessage
    const colonMatch = userMessage.match(/(?:voiceover|narasi|suara|teks|ucapan)\s*(?::|adalah)?\s*["'“]?([^"'”\n]+)["'”]?/i)
    if (colonMatch && colonMatch[1]) {
      speechText = colonMatch[1].trim()
    } else {
      speechText = userMessage.replace(/(?:buatkan|buat|tambahkan|tambah|voiceover|narasi|suara|gadis|ardi)/gi, "").trim()
    }

    if (!speechText || speechText.length < 3) {
      speechText = "Halo, ini adalah narasi suara otomatis yang dibuat langsung di editor video Anda."
    }

    const isFemale = textLower.includes("gadis") || textLower.includes("wanita") || textLower.includes("cewek")
    const voice = isFemale ? "id-ID-GadisNeural" : "id-ID-ArdiNeural"

    try {
      const voResult = await createVoiceover({
        text: speechText,
        voice,
        projectId: project.id,
        userId,
      })

      await applyAgentEdit(userId, project.id, (state) => {
        const { ops } = addClipOps(
          state,
          {
            kind: "media",
            mediaId: voResult.mediaId,
            at: 0,
            duration: voResult.durationSec,
            volume: 1.0,
            track: "auto",
          },
          {
            width: project.width,
            height: project.height,
            newId: () => crypto.randomUUID(),
            media: {
              id: voResult.mediaId,
              kind: "audio",
              name: `Voiceover · ${voice}`,
              url: voResult.url,
              durationSec: voResult.durationSec,
              thumbnailUrl: null,
              width: null,
              height: null,
            },
          }
        )
        return ops
      })

      actions.push({
        type: "voiceover",
        title: `Voiceover dibuat (${isFemale ? "Gadis" : "Ardi"})`,
        description: `Durasi: ${voResult.durationSec}s · Audio track`,
      })

      return {
        reply: `🎙️ **Voiceover Berhasil Dibuat & Ditambahkan ke Timeline!**\n\n* **Karakter Suara**: ${isFemale ? "Gadis (Wanita Indonesia)" : "Ardi (Pria Indonesia)"}\n* **Teks**: *"${speechText}"*\n* **Durasi**: ${voResult.durationSec} detik\n\nKlip audio sudah masuk ke timeline dan siap diputar.`,
        actions,
      }
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err)
      return { reply: `⚠️ Terjadi kendala saat membuat voiceover: ${reason}`, actions: [] }
    }
  }

  // =========================================================================
  // 9. INTENT: Tambah Teks / Judul Animasi Baru
  // =========================================================================
  if (textLower.includes("tambah teks") || textLower.includes("tambah judul") || textLower.includes("tambahkan teks") || textLower.includes("buat teks")) {
    let textContent = "Teks Baru"
    const textMatch = userMessage.match(/(?:teks|judul|tulisan|kata)\s*(?::|adalah)?\s*["'“]?([^"'”\n]+)["'”]?/i)
    if (textMatch && textMatch[1]) textContent = textMatch[1].trim()

    let preset: "title" | "subtitle" | "body" | "quote" = "title"
    if (textLower.includes("sub")) preset = "subtitle"
    else if (textLower.includes("quote")) preset = "quote"

    let animateIn: "pop" | "rise" | "scale" | "wipe" | "blur" | "none" = "pop"
    if (textLower.includes("rise")) animateIn = "rise"
    else if (textLower.includes("scale")) animateIn = "scale"
    else if (textLower.includes("wipe")) animateIn = "wipe"

    let color = "#FFFFFF"
    for (const [colName, colHex] of Object.entries(COLOR_MAP)) {
      if (textLower.includes(colName)) {
        color = colHex
        break
      }
    }

    await applyAgentEdit(userId, project.id, (state) => {
      const { ops } = addClipOps(
        state,
        {
          kind: "text",
          preset,
          text: textContent,
          at: 0,
          duration: 4,
          color,
          animateIn,
          animateOut: "none",
          track: "new-top",
        },
        { width: project.width, height: project.height, newId: () => crypto.randomUUID() }
      )
      return ops
    })

    actions.push({
      type: "add_text",
      title: `Menambahkan teks: "${textContent}"`,
      description: `Preset ${preset} · Animasi ${animateIn} · Warna ${color}`,
    })

    return {
      reply: `✨ **Klip Teks Berhasil Ditambahkan!**\n\n* **Isi Teks**: "${textContent}"\n* **Preset**: ${preset}\n* **Animasi Masuk**: ${animateIn}\n* **Warna**: ${color}\n\nKlip berada di track teratas timeline.`,
      actions,
    }
  }

  // =========================================================================
  // 10. INTENT: Ubah Durasi Proyek
  // =========================================================================
  if (textLower.includes("durasi") || textLower.includes("duration") || textLower.includes("panjang video")) {
    const numMatch = userMessage.match(/(\d+)\s*(?:detik|s|sec|frame)?/i)
    if (numMatch && numMatch[1]) {
      const sec = parseInt(numMatch[1], 10)
      if (sec >= 1 && sec <= 300) {
        await applyAgentEdit(userId, project.id, () => [
          { type: "updateProject", patch: { durationInFrames: sec * FPS } },
        ])
        actions.push({
          type: "update_duration",
          title: `Durasi proyek diubah menjadi ${sec} detik`,
        })
        return {
          reply: `⏱️ Durasi video berhasil diubah menjadi **${sec} detik** (${sec * FPS} frame).`,
          actions,
        }
      }
    }
  }

  // =========================================================================
  // 11. INTENT: Buat Video Penuh Ucapan Ulang Tahun
  // =========================================================================
  if (
    (textLower.includes("ulang tahun") || textLower.includes("birthday")) &&
    (textLower.includes("buat") || textLower.includes("bikin") || textLower.includes("short") || textLower.includes("video"))
  ) {
    let targetName = "Eko"
    const nameMatch = userMessage.match(/(?:untuk|buat|tentang|ke)\s+([A-Za-z]+)/i)
    if (nameMatch && nameMatch[1] && !["video", "short", "ucapan", "ulang"].includes(nameMatch[1].toLowerCase())) {
      targetName = nameMatch[1]
    }

    let durSec = 10
    const durMatch = userMessage.match(/(\d+)\s*(?:detik|s|sec)/i)
    if (durMatch && durMatch[1]) durSec = Math.min(30, Math.max(5, parseInt(durMatch[1], 10)))

    const scriptNarasi = `Selamat ulang tahun untuk ${targetName}! Semoga panjang umur, sehat selalu, dan tercapai semua impian luar biasamu.`

    let voResult = null
    try {
      voResult = await createVoiceover({
        text: scriptNarasi,
        voice: textLower.includes("gadis") || textLower.includes("cewek") ? "id-ID-GadisNeural" : "id-ID-ArdiNeural",
        projectId: project.id,
        userId,
      })
      durSec = Math.max(durSec, Math.ceil(voResult.durationSec + 1))
    } catch (err) {
      console.error("Voiceover error:", err)
    }

    await applyAgentEdit(userId, project.id, (state) => {
      const ops = []
      const width = project.width
      const height = project.height

      ops.push({
        type: "updateProject" as const,
        patch: { durationInFrames: durSec * FPS },
      })

      const bgElement = findBuiltinElement("gradient-mesh")
      if (bgElement) {
        const bgRes = addClipOps(
          state,
          {
            kind: "element",
            elementId: "gradient-mesh",
            at: 0,
            duration: durSec,
            track: "new-bottom",
          },
          { width, height, newId: () => crypto.randomUUID(), element: bgElement }
        )
        ops.push(...bgRes.ops)
      }

      const titleRes = addClipOps(
        state,
        {
          kind: "text",
          preset: "title",
          text: `🎉 Happy Birthday ${targetName}!`,
          at: 0.5,
          duration: 4.5,
          color: "#FFFFFF",
          fontSize: 72,
          animateIn: "pop",
          animateOut: "none",
          track: "new-top",
        },
        { width, height, newId: () => crypto.randomUUID() }
      )
      ops.push(...titleRes.ops)

      const subRes = addClipOps(
        state,
        {
          kind: "text",
          preset: "subtitle",
          text: "✨ Semoga Panjang Umur & Sukses Selalu ✨",
          at: 5.0,
          duration: Math.max(3, durSec - 5.5),
          color: "#FEF08A",
          fontSize: 48,
          animateIn: "rise",
          animateOut: "none",
          track: "auto",
        },
        { width, height, newId: () => crypto.randomUUID() }
      )
      ops.push(...subRes.ops)

      if (voResult) {
        const voClipRes = addClipOps(
          state,
          {
            kind: "media",
            mediaId: voResult.mediaId,
            at: 0.5,
            duration: voResult.durationSec,
            volume: 1.0,
            track: "auto",
          },
          {
            width,
            height,
            newId: () => crypto.randomUUID(),
            media: {
              id: voResult.mediaId,
              kind: "audio",
              name: `Voiceover · ${voResult.voice}`,
              url: voResult.url,
              durationSec: voResult.durationSec,
              thumbnailUrl: null,
              width: null,
              height: null,
            },
          }
        )
        ops.push(...voClipRes.ops)
      }

      const confettiEl = findBuiltinElement("confetti-burst")
      if (confettiEl) {
        const confRes = addClipOps(
          state,
          {
            kind: "element",
            elementId: "confetti-burst",
            at: Math.max(0, durationSec - 3),
            duration: 3,
            track: "auto",
          },
          { width, height, newId: () => crypto.randomUUID(), element: confettiEl }
        )
        ops.push(...confRes.ops)
      }

      return ops
    })

    if (voResult) {
      try {
        await syncToVoiceover({
          projectId: project.id,
          userId,
          timings: voResult.timing,
          leadIn: 1.0,
          leadOut: 1.5,
        })
      } catch (syncErr) {
        console.warn("syncToVoiceover error:", syncErr)
      }
    }

    actions.push({
      type: "create_video",
      title: `Membuat video ucapan ulang tahun untuk ${targetName}`,
      description: `Durasi ${durSec}s · Animasi Pop & Rise · Background Gradient · Voiceover Neural`,
    })

    return {
      reply: `✅ **Video Motion Ulang Tahun Berhasil Dibuat!**\n\n1. 🎨 **Background**: Gradient Mesh (${durSec}s)\n2. ✨ **Teks Judul**: *"🎉 Happy Birthday ${targetName}!"* (Pop)\n3. 🌟 **Teks Doa**: *"✨ Semoga Panjang Umur & Sukses Selalu ✨"* (Rise)\n4. 🎙️ **Voiceover**: Narasi audio Edge-TTS Bahasa Indonesia\n\nTekan tombol **Play** untuk melihat preview! 🚀`,
      actions,
    }
  }

  // =========================================================================
  // 11.5 INTENT: Dynamic Topic Video Generator ("buat video ulik fakta tentang garam...")
  // =========================================================================
  if (
    (textLower.includes("buat video") || textLower.includes("bikin video") || textLower.includes("ulik") || textLower.includes("fakta")) &&
    (textLower.includes("tentang") || textLower.includes("garam") || textLower.includes("kopi") || textLower.includes("fakta"))
  ) {
    // Extract topic
    let topic = "Garam"
    const topicMatch = userMessage.match(/(?:tentang|ulik|fakta|mengenai)\s+([A-Za-z0-9\s]+?)(?:,|\.|\s+sekalian|\s+dengan|\s+dan|\s+buat|$)/i)
    if (topicMatch && topicMatch[1]) {
      const candidate = topicMatch[1].replace(/(?:video|fakta|ulik|tentang)/gi, "").trim()
      if (candidate.length >= 3) topic = candidate.charAt(0).toUpperCase() + candidate.slice(1)
    }

    // Determine voice type
    const isFemale = textLower.includes("gadis") || textLower.includes("wanita") || textLower.includes("cewek")
    const voice = isFemale ? "id-ID-GadisNeural" : "id-ID-ArdiNeural"

    // Dynamic educational scripts based on topic
    let titleText = `FAKTA UNIK ${topic.toUpperCase()} 🧂`
    let fact1 = `${topic} bukan sekadar bahan biasa, tapi punya sejarah dan fungsi yang menakjubkan.`
    let fact2 = `Tubuh dan alam semesta sangat bergantung pada keseimbangan unsur ${topic.toLowerCase()}.`
    let narasi = `Tahukah kamu fakta menarik tentang ${topic.toLowerCase()}? ${topic} bukan hanya hal biasa yang kita temui sehari-hari. Sejak ribuan tahun lalu, ${topic.toLowerCase()} telah menjadi bagian penting peradaban, bahkan pernah bernilai sangat tinggi. Tanpa ${topic.toLowerCase()}, banyak hal di sekitar kita tidak akan bekerja dengan sempurna. ${topic}, sederhana namun luar biasa!`

    if (topic.toLowerCase().includes("garam")) {
      titleText = "FAKTA MENARIK GARAM 🧂"
      fact1 = "Garam pernah menjadi mata uang berharga di zaman Romawi kuno."
      fact2 = "Tubuh kita butuh garam untuk fungsi saraf & detak jantung yang sehat."
      narasi = "Tahukah kamu fakta mengejutkan tentang garam? Garam bukan sekadar bumbu dapur biasa. Di zaman kuno, garam sangat berharga hingga dijadikan mata uang untuk menggaji tentara Romawi! Selain itu, tubuh manusia sangat membutuhkan garam agar saraf dan jantung kita bisa bekerja normal. Garam, kecil tapi sangat berharga!"
    } else if (topic.toLowerCase().includes("kopi")) {
      titleText = "FAKTA SERU KOPI ☕"
      fact1 = "Kopi pertama kali ditemukan oleh seorang penggembala kambing di Ethiopia."
      fact2 = "Aroma kopi terbukti bisa meredakan stres bahkan sebelum diminum."
      narasi = "Tahukah kamu sejarah di balik secangkir kopi? Kopi pertama kali ditemukan saat kambing di Ethiopia terlihat bersemangat setelah memakan buah kopi! Sekarang, kopi menjadi minuman paling populer di dunia. Menikmati kopi, semangat setiap hari!"
    }

    // Generate voiceover
    let voRes = null
    let durationSec = 14
    try {
      voRes = await createVoiceover({
        text: narasi,
        voice,
        projectId: project.id,
        userId,
      })
      durationSec = Math.max(14, Math.ceil(voRes.durationSec + 1))
    } catch (err) {
      console.error("Voiceover error in topic generator:", err)
    }

    // Build complete video scenes on timeline
    await applyAgentEdit(userId, project.id, (state) => {
      const ops = []
      const width = project.width
      const height = project.height

      // 1. Update duration
      ops.push({
        type: "updateProject" as const,
        patch: { durationInFrames: durationSec * FPS, name: `Fakta ${topic}` },
      })

      // 2. Background element
      const bgElement = findBuiltinElement("gradient-mesh")
      if (bgElement) {
        const bgRes = addClipOps(
          state,
          {
            kind: "element",
            elementId: "gradient-mesh",
            at: 0,
            duration: durationSec,
            track: "new-bottom",
          },
          { width, height, newId: () => crypto.randomUUID(), element: bgElement }
        )
        ops.push(...bgRes.ops)
      }

      // 3. Title clip (0s - 4.5s)
      const titleRes = addClipOps(
        state,
        {
          kind: "text",
          preset: "title",
          text: titleText,
          at: 0.3,
          duration: 4.2,
          color: "#FFFFFF",
          fontSize: 68,
          animateIn: "pop",
          animateOut: "none",
          track: "new-top",
        },
        { width, height, newId: () => crypto.randomUUID() }
      )
      ops.push(...titleRes.ops)

      // 4. Fact 1 clip (4.5s - 9.0s)
      const f1Res = addClipOps(
        state,
        {
          kind: "text",
          preset: "subtitle",
          text: `📌 ${fact1}`,
          at: 4.6,
          duration: 4.4,
          color: "#FEF08A",
          fontSize: 44,
          animateIn: "rise",
          animateOut: "none",
          track: "auto",
        },
        { width, height, newId: () => crypto.randomUUID() }
      )
      ops.push(...f1Res.ops)

      // 5. Fact 2 / Kesimpulan clip (9.0s - selesai)
      const f2Res = addClipOps(
        state,
        {
          kind: "text",
          preset: "subtitle",
          text: `💡 ${fact2}`,
          at: 9.1,
          duration: Math.max(3.5, durationSec - 9.5),
          color: "#93C5FD",
          fontSize: 44,
          animateIn: "scale",
          animateOut: "none",
          track: "auto",
        },
        { width, height, newId: () => crypto.randomUUID() }
      )
      ops.push(...f2Res.ops)

      // 6. Voiceover audio clip
      if (voRes) {
        const voClipRes = addClipOps(
          state,
          {
            kind: "media",
            mediaId: voRes.mediaId,
            at: 0.3,
            duration: voRes.durationSec,
            volume: 1.0,
            track: "auto",
          },
          {
            width,
            height,
            newId: () => crypto.randomUUID(),
            media: {
              id: voRes.mediaId,
              kind: "audio",
              name: `Voiceover · ${topic} (${voRes.voice})`,
              url: voRes.url,
              durationSec: voRes.durationSec,
              thumbnailUrl: null,
              width: null,
              height: null,
            },
          }
        )
        ops.push(...voClipRes.ops)
      }

      const confettiEl = findBuiltinElement("confetti-burst")
      if (confettiEl) {
        const confRes = addClipOps(
          state,
          {
            kind: "element",
            elementId: "confetti-burst",
            at: Math.max(0, durationSec - 3),
            duration: 3,
            track: "auto",
          },
          { width, height, newId: () => crypto.randomUUID(), element: confettiEl }
        )
        ops.push(...confRes.ops)
      }

      return ops
    })

    if (voRes) {
      try {
        await syncToVoiceover({
          projectId: project.id,
          userId,
          timings: voRes.timing,
          leadIn: 1.0,
          leadOut: 1.5,
        })
      } catch (syncErr) {
        console.warn("syncToVoiceover error:", syncErr)
      }
    }

    actions.push({
      type: "create_topic_video",
      title: `Membuat video ulik fakta tentang "${topic}"`,
      description: `Durasi: ${durationSec}s · Voiceover ${isFemale ? "Gadis" : "Ardi"} · 3 Scene Teks & Background Motion`,
    })

    return {
      reply: `🎬 **Video Motion Fakta Tentang ${topic.toUpperCase()} Selesai Dibuat & Dipadukan!**

Berikut susunan video yang telah saya buatkan di timeline Anda:
1. 🎨 **Background Motion**: *Gradient Mesh* animasi dinamis (${durationSec} detik)
2. ✨ **Judul Utama (0s - 4.5s)**: *"${titleText}"* dengan efek Pop
3. 📌 **Fakta 1 (4.5s - 9s)**: *"${fact1}"* dengan efek Rise
4. 💡 **Fakta 2 / Intisari (9s - akhir)**: *"${fact2}"* dengan efek Scale
5. 🎙️ **Voiceover Terpadu**: Narasi audio Edge-TTS alami Bahasa Indonesia telah disinkronkan tepat di track audio!

Silakan tekan tombol **Play (▶️)** di tengah layar untuk melihat dan mendengarkan hasilnya! 🚀`,
      actions,
    }
  }

  // =========================================================================
  // 12. Fallback Respons Cerdas
  // =========================================================================
  const reply = `Saya siap menjalankan perintah edit untuk video **"${project.name}"**! 🎬\n\nCobalah salah satu perintah berikut:\n* 🔍 *"Coba cek apa yang ada disini"* — Memeriksa seluruh isi dan klip video\n* ✏️ *"Ganti teks [nama] jadi [baru]"* — Mengubah teks klip di timeline\n* 🎨 *"Ubah warna teks [nama] jadi kuning / merah / biru"* — Mengubah warna klip\n* ⏱️ *"Geser klip [nama] ke detik ke-5"* — Mengatur timing klip\n* 🗑️ *"Hapus klip [nama]"* — Menghapus klip tertentu\n* 🎙️ *"Buat voiceover: [teks] suara gadis"* — Menghasilkan narasi suara\n* 🎵 *"Tambah sound effect whoosh"* — Menambahkan efek suara\n\nSilakan ketik perintah yang Anda inginkan!`

  return { reply, actions }
}
