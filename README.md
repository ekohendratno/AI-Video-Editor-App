# 🎬 Motion — AI Video Editor & Automated Motion Engine

> **Motion** adalah aplikasi editor video berbasis web modern dengan engine motion grafik deterministik, integrasi **Microsoft Edge-TTS** neural voiceover, panel **AI Chat Agent** di dalam editor, dan **Model Context Protocol (MCP) Server** yang memungkinkan Claude Code atau AI Agent lain membuat video secara otomatis dari satu topik prompt.

---

## 🌟 Fitur Utama

### 1. Editor Video Interaktif Berbasis Web
* **Multi-Format & Multi-Track**: Mendukung format `9:16` (Shorts/Reels/TikTok), `16:9` (YouTube/Landscape), dan `1:1` (Instagram/Square) pada 30 FPS.
* **Canvas Remotion & Live Preview**: Preview video real-time dengan scrubbing akurat per frame.
* **Timeline Canggih**: Trim, split, snap, reorder track, volume control, audio fade-in/fade-out, dan grouping sections.
* **Multi-Layer Clips**: Video, gambar, audio/SFX, teks dengan preset animasi (pop, rise, scale, wipe), dan *code clips*.

### 2. Dual-Engine Neural Voiceover (Google Gemini Studio TTS & Microsoft Edge-TTS)
* **Primary Engine: Google Gemini Studio TTS**:
  - Menggunakan model `gemini-3.8-flash-tts` via Google GenAI SDK (`google-genai`).
  - Menghasilkan intonasi suara yang sangat alami, ekspresif, dan berkarakter manusia asli.
  - Karakter suara prebuilt: **`Sola`** (wanita, hangat & bersahabat), **`Charon`** (pria, dalam & berwibawa), **`Puck`**, **`Kore`**, **`Fenrir`**, **`Aoede`**, dll.
  - Cukup pasang `GEMINI_API_KEY` di `.env.local`, Google Gemini TTS otomatis menjadi engine utama!
* **Fallback / Offline Engine: Microsoft Edge-TTS**:
  - Gratis tanpa API key & tanpa batas kuota.
  - Otomatis aktif sebagai penyelamat jika API key Google belum disetel atau limit kuota tercapai (*graceful fallback*).
  - Pilihan suara Indonesia: `gadis` (`id-ID-GadisNeural`) dan `ardi` (`id-ID-ArdiNeural`).
* **Auto-Rate Adjustment (`max_seconds`)**: Otomatis mempercepat tempo bicara (hingga +50%) jika durasi naskah melebihi batas target.
* **Sentence-Level Timings**: Mengembalikan data waktu per kalimat (*SentenceBoundary*) untuk sinkronisasi teks, kartu animasi, dan efek suara.

### 3. Tool Sinkronisasi Cerdas (`sync_to_voiceover`)
* Menghubungkan narasi suara dengan elemen visual di timeline secara presisi.
* Otomatis mengatur durasi proyek = **durasi voiceover + 1,0 dtk pembuka (lead-in) + 1,5 dtk penutup (lead-out)**.
* Menggeser judul/hook, kartu fakta, animasi teks, dan efek suara agar muncul tepat saat kalimat diucapkan.

### 4. Perpustakaan Animasi Motion Pack Baru
Seluruh elemen bersifat **100% deterministik** (tanpa `Math.random()`), menjamin hasil render selalu konsisten:
* 🎯 **Hook Banner** (`hook-banner`): Banner pembuka shorts dengan badge (*"TAHUKAH KAMU?"*) dan headline animasi pop.
* 📋 **Fact Card** (`fact-card`): Kartu fakta bernomor (*"FAKTA 1/4"*) dengan judul, deskripsi, dan border glowing.
* 🔢 **Number Counter** (`number-counter`): Angka animasi menghitung naik secara dinamis dari nilai awal ke target.
* 📊 **Progress Bar** (`progress-bar`): Indikator garis progres video (posisi atas atau bawah).
* 🎊 **Confetti Burst** (`confetti-burst`): Partikel konfeti berhamburan dengan simulasi gravitasi deterministik berbasis pseudo-hash sinus.
* 🌈 **Gradient Mesh** (`gradient-mesh`): Background animasi gradien modern dan dinamis.

### 5. AI Motion Chat (In-Editor Assistant)
* Panel chat terintegrasi langsung di sebelah kanan editor video.
* Dapat memeriksa status proyek, mengedit teks klip, mengubah warna, mengatur animasi, menambahkan voiceover, efek suara, hingga membuat video lengkap secara instan tanpa perlu membuka terminal eksternal.

### 6. Ekspor Video MP4 Lokal & Probe Verifikasi
* **`export_video`**: Merender video langsung di mesin lokal menjadi file **MP4 (H.264 + AAC 30 FPS)** tanpa ketergantungan cloud task.
* **`probe_export`**: Memeriksa file video hasil ekspor menggunakan ffmpeg untuk memastikan durasi, resolusi, jumlah frame, dan codec valid sebelum diserahkan ke pengguna.

---

## 🚀 Panduan Penggunaan

### A. Cara Menjalankan Aplikasi

> 💡 **PENTING**: Untuk menjalankan aplikasi sehari-hari/development, gunakan **`npm run dev`**, BUKAN `npm run start`.  
> Perintah `npm run start` adalah untuk mode *Production* dan membutuhkan proses `npm run build` terlebih dahulu.

#### Opsi 1: Paling Mudah (1-Klik di Windows)
Cukup **double-click** file:
👉 **`start-editor.bat`**  
*(File ini otomatis masuk ke direktori proyek dan menjalankan server `http://localhost:3000`).*

---

#### Opsi 2: Menggunakan Terminal / Command Prompt

1. **Buka Terminal / PowerShell / CMD**:
   Masuk ke folder proyek:
   ```bash
   cd c:\mycursor\AI-Video-Editor-App
   ```

2. **Jalankan Mode Development (Direkomendasikan)**:
   ```bash
   npm run dev
   ```
   *(Di Windows PowerShell jika ada pembatasan script execution policy, gunakan: `npm.cmd run dev`)*

3. **Buka Browser**:
   Buka alamat: **`http://localhost:3000`**

---

#### Opsi 3: Menjalankan Mode Production (`npm run start`)
Jika Anda ingin menjalankan aplikasi dengan `npm run start`, Anda **wajib** melakukan build terlebih dahulu:
```bash
# 1. Build aplikasi terlebih dahulu:
npm run build

# 2. Setelah build selesai, baru jalankan production server:
npm run start
```

---

#### Catatan Prasyarat:
- **Node.js**: v18+ atau v20+
- **Python**: 3.10+ dengan package Edge-TTS & Google GenAI:
  ```bash
  pip install edge-tts imageio-ffmpeg google-genai
  ```
- **File `.env.local`**: Pastikan file `.env.local` sudah ada di folder `AI-Video-Editor-App` berisi konfigurasi database dan API key.

---

### B. Menggunakan AI Chat di Dalam Editor
1. Buka proyek video di editor.
2. Klik tombol **AI Chat** di sudut kanan atas untuk membuka panel asisten.
3. Contoh perintah yang dapat Anda ketikkan:
   - *"Coba cek apa yang ada disini"* — Memeriksa seluruh informasi dan klip timeline.
   - *"Ganti teks 'FAKTA UNIK SIPUT' jadi 'SIPUT AJAIB'"* — Mengubah teks klip tertentu.
   - *"Ubah warna teks judul jadi kuning"* — Mengubah warna teks.
   - *"Geser klip konfeti ke detik 15"* — Mengatur posisi waktu klip.
   - *"Buat video 9:16 tentang 4 komponen komputer"* — Membuat hook, overview, empat scene fakta, recap/confetti, voiceover, dan SFX yang diselaraskan.
   - *"Fakta unik siput"* atau *"Palung Mariana"* — Menggunakan scene plan animasi dan QA render frame otomatis.
   - *"Tambah sound effect whoosh di detik 0"* — Menambahkan efek suara.
4. Untuk video topik baru, chat menyimpan **Motion Design Kit** ke daftar elemen **Mine** agar dapat dipakai ulang. Hasilnya diperiksa untuk celah timeline, keterbacaan, safe zone, dan SFX, lalu `render_frames` dijalankan pada entrance, tengah, dan exit tiap scene. Jika proyek sudah berisi klip, chat meminta konfirmasi; kirim ulang permintaan dengan format **"Ganti timeline: [permintaan]"** untuk mengganti timeline. Jika render gagal, chat melaporkan kegagalan alih-alih menyatakan video selesai.
5. Jika provider **Claude/Anthropic** dipilih dan API key tersedia, agent memakai tool proyek/media/klip/audio/render yang sama dengan MCP, dibatasi ke proyek yang sedang dibuka. Setelah perubahan, QA otomatis mengirim frame dan temuan struktur/audio kembali ke Claude untuk perbaikan, maksimal tiga iterasi; setelah batas itu edit baru ditolak dan hasil yang belum lolos QA dilaporkan sebagai parsial.

---

### C. Menghubungkan ke Berbagai AI Agent (Antigravity, Cursor, ChatGPT, Codex, Claude)

Server MCP Motion kini bersifat **Universal** dan dapat dihubungkan ke platform AI manapun baik melalui **Streamable HTTP (SSE)** maupun **Stdio Bridge (`scripts/mcp-stdio.mjs`)**:

#### 1. Google Antigravity
Di Antigravity, skill pembuatan video otomatis telah terpasang di:  
`~/.gemini/antigravity/skills/motion-video-editor/SKILL.md`.  
Untuk mendaftarkan MCP tools ke Antigravity, tambahkan ke file konfigurasi MCP Antigravity (`~/.gemini/antigravity/mcp/motion.json` atau via workspace):
```json
{
  "name": "motion",
  "command": "node",
  "args": ["c:/mycursor/AI-Video-Editor-App/scripts/mcp-stdio.mjs"]
}
```

---

#### 2. Cursor IDE
File konfigurasi sudah otomatis tersedia di `.cursor/mcp.json`. Atau tambahkan di **Cursor Settings > Features > MCP Servers**:
* **Name**: `motion-video-editor`
* **Type**: `command`
* **Command**: `node c:/mycursor/AI-Video-Editor-App/scripts/mcp-stdio.mjs`

---

#### 3. Claude Code & Claude Desktop
Tambahkan ke konfigurasi Claude Anda (`~/.claude.json` untuk Claude Code atau `claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "motion": {
      "type": "http",
      "url": "http://localhost:3000/api/mcp",
      "headers": {
        "Authorization": "Bearer local"
      }
    }
  }
}
```
*(Catatan: Anda juga bisa menggunakan API Key dari tab Claude di editor, atau gunakan `Bearer local` untuk koneksi lokal instan).*

---

#### 4. Windsurf / Codeium
Tambahkan pada `~/.codeium/windsurf/mcp_config.json`:
```json
{
  "mcpServers": {
    "motion": {
      "command": "node",
      "args": ["c:/mycursor/AI-Video-Editor-App/scripts/mcp-stdio.mjs"]
    }
  }
}
```

---

#### 5. ChatGPT / Codex / OpenAI MCP Client
Untuk client MCP berbasis HTTP:
* **Endpoint URL**: `http://localhost:3000/api/mcp`
* **Header**: `Authorization: Bearer local`
* **Transport**: `sse` / `streamable-http`

---

### D. Skill Pembuatan Video untuk AI (`SKILL.md`)
Berkas panduan **`SKILL.md`** telah disediakan agar AI memahami:
- **Formula 4 Babak Video Pendek**: Hook (0-3s), Fakta (3-18s), Puncak (18-25s), Outro (25s+).
- **Aturan Koordinat & Safe Zone**: Canvas 9:16 (1080×1920) dan batas teks aman.
- **SOP Eksekusi Tool**: `generate_voiceover` $\rightarrow$ `add_element` $\rightarrow$ `sync_to_voiceover` $\rightarrow$ `add_sound_effect` $\rightarrow$ `render_frames` $\rightarrow$ `export_video` $\rightarrow$ `probe_export`.
- **Lokasi File Skill**:
  - `skills/motion-video-editor/SKILL.md` (Repositori)
  - `~/.gemini/antigravity/skills/motion-video-editor/SKILL.md` (Antigravity Global)
  - `.cursor/skills/motion-video-editor/SKILL.md` (Cursor Workspace)

## 🤖 Panduan Khusus AI Agent (MCP Tools & SOP)

Untuk agen AI (Claude Code, Antigravity, Cursor Agent) yang mengendalikan editor ini, berikut referensi tool dan SOP pembuatan video otomatis:

### 1. Daftar Tool MCP Penting
* **`get_guide`**: Membaca panduan dan aturan desain lengkap.
* **`get_project`**: Mengambil struktur track, klip, format, dan durasi proyek saat ini.
* **`generate_voiceover`**:
  ```json
  {
    "text": "Naskah narasi lengkap yang ingin diucapkan.",
    "voice": "gadis",
    "max_seconds": 25,
    "at": 0
  }
  ```
  *Kembalian: `{ file, durasi_detik, voice, rate, timing[] }`.*
* **`list_voices`**: Melihat suara Edge-TTS yang tersedia (`filter: "id-ID"`).
* **`sync_to_voiceover`**:
  ```json
  {
    "timings": [ /* timing[] dari generate_voiceover */ ],
    "leadIn": 1.0,
    "leadOut": 1.5
  }
  ```
* **`sync_scenes_to_transcript`**: Memetakan entrance scene ke akhir kalimat dan menyelaraskan SFX pasangannya ke batas yang sama.
* **`add_element`**: Memasang elemen motion pack (`hook-banner`, `fact-card`, `number-counter`, `progress-bar`, `confetti-burst`, `gradient-mesh`).
* **`list_sound_effects` & `add_sound_effect`**: Memasang SFX (`effectId`: 'whoosh', 'pop', 'reveal-chime', 'riser').
* **`render_frames`**: Merender cuplikan visual still frame untuk diverifikasi sebelum selesai (`count: 6`).
* **`export_video`**: Merender MP4 H.264+AAC secara lokal.
* **`probe_export`**: Memvalidasi file video hasil ekspor (`filePath: "/exports/<id>.mp4"`).

### 2. Standar Operasional Pembuatan Video dari Satu Topik
Untuk prompt: *"Buat video fakta unik [topik] 30 detik"*
1. **Naskah**: Buat pembuka (hook 1–3 detik), 2–4 poin fakta, dan penutup.
2. **Voiceover**: Jalankan `generate_voiceover` dengan `voice: "gadis"` atau `"ardi"` dan `max_seconds: 25`. Simpan array `timing`.
3. **Bangun Timeline**:
   - Pasang latar belakang `gradient-mesh` di track bawah sepanjang video.
   - Pasang `hook-banner` di awal (detik 0–3.5).
   - Pasang `fact-card` untuk setiap poin fakta.
   - Pasang `progress-bar` di posisi atas (*top*).
   - Pasang `confetti-burst` di 3 detik terakhir.
4. **Sinkronisasi**: Jalankan `sync_to_voiceover` dengan data `timings` voiceover.
5. **Efek Suara**: Tambahkan `whoosh` pada hook dan setiap pergantian kartu, serta `pop` pada elemen animasi.
6. **Verifikasi Visual**: Jalankan `render_frames` dan periksa apakah tata letak bersih dan teks terbaca jelas di zona aman (safe zone).
7. **Ekspor & Probe**: Jalankan `export_video`, lalu periksa hasilnya dengan `probe_export`. **Jangan menyatakan selesai sebelum file MP4 lolos inspeksi!**

---

## 🧪 Menjalankan Test Suite

Proyek ini dilengkapi dengan rangkaian unit test menyeluruh menggunakan Vitest:
```bash
npm test
```
Seluruh 242 tes memeriksa kompatibilitas elemen motion, validator kode deterministik, sinkronisasi timeline, serta integritas tool agent.

---

## 📜 Lisensi
Lisensi gratis untuk penggunaan pribadi. Untuk kebutuhan komersial, silakan merujuk pada lisensi resmi proyek.
