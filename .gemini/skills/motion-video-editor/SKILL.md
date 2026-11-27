---
name: motion-video-editor
description: Expert skill for AI Agents (Antigravity, Claude, Cursor, ChatGPT, Codex) to autonomously plan, script, animate, sync, and export short-form motion videos using the Motion Video Editor MCP Server.
---

# 🎬 Skill: Motion Video Editor (Autonomous Video Production)

Gunakan skill ini setiap kali Anda (AI Agent) diminta membuat, mengedit, atau menyusun video motion pendek (Shorts, Reels, TikTok, Explainer, atau Fakta Unik) di **Motion Video Editor**.

---

## 🎯 1. Filosofi & Formula Video Pendek Viral (30 Detik)

Sebuah video pendek yang efektif terdiri dari 4 babak:

| Babak | Rentang Waktu | Elemen Kunci | Tujuan |
|---|---|---|---|
| **1. Hook Visual & Audio** | 0.0s – 3.5s | `hook-banner`, SFX `whoosh`, teks besar | Menahan scroll penonton di 3 detik pertama |
| **2. Isi / Fakta 1 & 2** | 3.5s – 18.0s | `fact-card`, `number-counter`, SFX `pop` | Memberikan informasi bernilai tinggi dengan transisi cepat |
| **3. Intisari / Puncak** | 18.0s – 25.0s | Highlight card, text preset `accent` | Klimaks cerita atau poin paling mengejutkan |
| **4. Outro & Call to Action** | 25.0s – selesai | `confetti-burst`, SFX `reveal-chime` | Penutup berkesan & perayaan |

---

## ⚙️ 2. Aturan Mutlak (Non-Negotiable Constraints)

1. **Satuan Waktu Selalu Detik**: Seluruh tool (`at`, `duration`, `trimStart`, `leadIn`, `leadOut`) memakai angka desimal **detik** (contoh: `2.5`, `0.3`).
2. **Koordinat Kanvas**:
   - Format `9:16` = **1080 × 1920** px (Shorts/Reels).
   - Format `16:9` = **1920 × 1080** px (YouTube).
   - Format `1:1` = **1080 × 1080** px (Feed).
   - Titik `0, 0` di pojok kiri atas.
3. **Safe Zone (Zona Aman 9:16)**:
   - Hindari meletakkan teks penting di 15% paling atas (tertutup header app) dan 25% paling bawah (tertutup tombol like, komentar, caption aplikasi).
   - Area teks optimal: $Y$ antara `400` hingga `1400` pixel.
4. **Kode 100% Deterministik**:
   - **DILARANG KERAS** menggunakan `Math.random()` di code clip atau elemen animasi.
   - Gunakan fungsi `M.rand(seed)` atau fungsi sinus berulang untuk partikel agar tiap frame ter-render konsisten di preview maupun export.
5. **Wajib Loop Verifikasi**:
   - Agen **TIDAK BOLEH** menyatakan selesai sebelum menjalankan `render_frames` $\rightarrow$ `export_video` $\rightarrow$ `probe_export`!

---

## 🎙️ 3. Panduan Voiceover (Dual-Engine)

Sistem menggunakan **Google Gemini Studio TTS** sebagai *Primary Engine*, dan **Microsoft Edge-TTS** sebagai *Fallback / Offline Engine*:

### Karakter Suara:
- **`Sola`** / **`gadis`**: Suara wanita ramah, hangat, dan sangat natural untuk konten edukasi/fakta.
- **`Charon`** / **`ardi`**: Suara pria berwibawa dan mantap untuk konten berita/dokumenter pendek.
- **`Puck`**: Ceria dan bersemangat.

### Parameter `max_seconds`:
Gunakan parameter `max_seconds` jika ingin durasi bicara dibatasi (contoh `max_seconds: 25`). Sistem otomatis menaikkan kecepatan bicara (hingga +50%) jika naskah sedikit kepanjangan.

---

## 🚀 4. SOP Langkah-demi-Langkah Pembuatan Video

### Langkah 1: Eksplorasi Proyek
Panggil:
```json
// Tool: get_project
{}
```
Ketahui `id`, `width`, `height`, dan `fps` (biasanya 30 FPS).

### Langkah 2: Buat Naskah & Narasi
Tulis naskah narasi yang menarik, padat, tanpa kata-kata bertele-tele. Panggil:
```json
// Tool: generate_voiceover
{
  "text": "Tahukah kamu fakta mengejutkan tentang garam? Di zaman Romawi kuno, garam sangat berharga hingga dijadikan mata uang untuk membayar gaji tentara! Selain itu, tubuh manusia sangat membutuhkan garam agar sistem saraf bekerja normal. Garam, kecil tapi sangat berharga!",
  "voice": "gadis",
  "max_seconds": 25,
  "at": 0
}
```
*Simpan array `timing` dari respon tool ini!*

### Langkah 3: Bangun Timeline Visual
1. **Latar Belakang**:
   ```json
   // Tool: add_element
   {
     "elementId": "gradient-mesh",
     "at": 0
   }
   ```
2. **Hook Pembuka**:
   ```json
   // Tool: add_element
   {
     "elementId": "hook-banner",
     "at": 0,
     "params": {
       "badge": "TAHUKAH KAMU?",
       "headline": "Fakta Mengejutkan Garam 🧂",
       "accentColor": "#f97316"
     }
   }
   ```
3. **Kartu Fakta 1**:
   ```json
   // Tool: add_element
   {
     "elementId": "fact-card",
     "at": 3.5,
     "params": {
       "step": "FAKTA 1/2",
       "title": "Mata Uang Zaman Romawi",
       "subtitle": "Pernah dipakai untuk menggaji tentara kekaisaran.",
       "badgeColor": "#facc15"
     }
   }
   ```
4. **Kartu Fakta 2**:
   ```json
   // Tool: add_element
   {
     "elementId": "fact-card",
     "at": 10.0,
     "params": {
       "step": "FAKTA 2/2",
       "title": "Penting Bagi Saraf & Jantung",
       "subtitle": "Keseimbangan elektrolit tubuh bertumpu pada garam.",
       "badgeColor": "#38bdf8"
     }
   }
   ```
5. **Progress Bar**:
   ```json
   // Tool: add_element
   {
     "elementId": "progress-bar",
     "at": 0,
     "params": { "color": "#f97316", "position": "top" }
   }
   ```
6. **Outro Confetti**:
   ```json
   // Tool: add_element
   {
     "elementId": "confetti-burst",
     "at": 18.0
   }
   ```

### Langkah 4: Kunci Sinkronisasi (`sync_to_voiceover`)
Panggil:
```json
// Tool: sync_to_voiceover
{
  "timings": [ /* timing[] dari respon generate_voiceover */ ],
  "leadIn": 1.0,
  "leadOut": 1.5
}
```
*Semua kartu dan klip teks akan bergeser otomatis mengikuti waktu kalimat dibacakan, dan durasi proyek disesuaikan.*

### Langkah 5: Beri Efek Suara (SFX)
```json
// Tool: add_sound_effect
{ "effectId": "whoosh", "at": 0.0, "volume": 0.3 }
{ "effectId": "pop", "at": 3.5, "volume": 0.4 }
{ "effectId": "pop", "at": 10.0, "volume": 0.4 }
{ "effectId": "reveal-chime", "at": 18.0, "volume": 0.35 }
```

### Langkah 6: Verifikasi Visual dengan `render_frames`
Ambil cuplikan still frames untuk memastikan tata letak estetik dan teks tidak tertabrak:
```json
// Tool: render_frames
{
  "count": 6
}
```
Periksa frame: pastikan tidak ada blank frame atau teks menutupi margin. Perbaiki jika perlu dengan `update_clip`.

### Langkah 7: Ekspor & Probe File Akhir
```json
// Tool: export_video
{}
```
Lalu verifikasi output dengan:
```json
// Tool: probe_export
{
  "filePath": "/exports/<exportId>.mp4"
}
```
Pastikan `valid: true`, durasi dan resolusi sesuai. Setelah lolos, laporkan hasil kepada pengguna!
