<!-- TRIGGER.DEV SKILLS START -->
## Trigger.dev agent skills

This project has Trigger.dev agent skills installed in `.claude/skills/`. Before writing or changing Trigger.dev code (background tasks, scheduled tasks, realtime, or chat.agent AI agents), load the most relevant skill: `trigger-authoring-tasks`, `trigger-getting-started`, `trigger-realtime-and-frontend`.
<!-- TRIGGER.DEV SKILLS END -->

---

# 🎬 Motion Video Editor — Claude Code MCP Guidelines

## 1. Project Overview & Architecture
- **App Name**: Motion — AI Video Editor
- **Stack**: Next.js 16.4.2 (Turbopack), Remotion 4.0.536, Drizzle ORM (MySQL), Edge-TTS (Python 3.10), ImageKit, ffmpeg.
- **MCP Endpoint**: `http://localhost:3000/api/mcp`
- **Supported Formats**:
  - `9:16` (Vertical/Shorts/Reels): **1080 × 1920** px, 30 FPS.
  - `16:9` (Landscape/YouTube): **1920 × 1080** px, 30 FPS.
  - `1:1` (Square/Feed): **1080 × 1080** px, 30 FPS.

## 2. Essential Tools & Capabilities
- **`generate_voiceover`**: Natural Neural voice narration via Microsoft Edge-TTS (Indonesian & International).
  - Parameters: `text`, `voice` ('gadis'|'ardi'|'guy'|'jenny'), `max_seconds` (auto-adjusts rate up to +50%), `at`.
  - Returns: `{ file, durasi_detik, voice, rate, timing[] }` with sentence-level boundaries.
- **`list_voices`**: Discover all available Edge-TTS voices with optional language filter (e.g. `'id-ID'`).
- **`sync_to_voiceover`**: Shifts text, code, and SFX clips to match speech sentence timestamps. Adjusts project duration = speech duration + 1.0s lead-in + 1.5s lead-out.
- **`add_element`**: Injects built-in animated motion components:
  - `hook-banner`: Opening hook badge & punchy headline.
  - `fact-card`: Numbered fact card ("FAKTA 1/4") with title & description.
  - `number-counter`: Animated counting numbers.
  - `progress-bar`: Top/bottom animated progress bar.
  - `confetti-burst`: Deterministic confetti celebration burst.
  - `gradient-mesh`: Smooth animated gradient background.
- **`list_sound_effects` & `add_sound_effect`**: Add audio effects (whoosh, pop, chime, riser, click).
- **`render_frames`**: Render still frames to inspect what you made. **Always call before finishing!**
- **`export_video`**: Renders MP4 video file locally (H.264 + AAC 30 FPS).
- **`probe_export`**: Verifies duration, frames, resolution, and codecs of exported file.

## 3. Strict Rules for AI Agents
1. **Never use `Math.random()` in code clips**: All animation must be deterministic. Use `M.rand(seed)` or sine-based pseudo-random functions.
2. **Units**: All times in tools are in **seconds** (float/number). Canvas coordinates are in pixels (0,0 at top-left).
3. **No External URLs in Clips**: Ingest files into ImageKit first via `add_media_from_url`, then use `mediaId`.
4. **Verification Loop**: Topic -> Script -> Voiceover -> Sync -> Build Scenes -> SFX -> `render_frames` -> Fix -> `export_video` -> `probe_export`. Never declare "done" without inspection.

## Project documents

- Before planning or implementing any feature, read [motion v1 — implementation plan](docs/plans/2026-10-16-motion-video-editor-v1.md). It remains the source of truth for overall scope, data model, and delivery decisions.
- For the built-in editor chat, also read [Motion editor chat with shared MCP tools](docs/plans/2026-11-08-mcp-backed-editor-chat.md). This plan extends v1 and supersedes only its “No built-in chat” exclusion.
