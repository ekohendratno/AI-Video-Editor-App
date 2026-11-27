<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project documents

- Before planning or implementing any feature, read [motion v1 — implementation plan](docs/plans/2026-10-16-motion-video-editor-v1.md). It is the source of truth for scope, data model, and delivery decisions. Where `_designs/` screenshots disagree with it, the plan wins.

---

# 🤖 Motion AI Agent & MCP Server Instructions

## 1. Core Principles & Constraints
1. **Time Units**: All tool times (`at`, `duration`, `from`, `to`, `trimStart`) are in **seconds** (float/number).
2. **Deterministic Rendering**: In canvas code clips and elements, **NEVER use `Math.random()`**. Use `M.rand(seed)` or sine-based pseudo-random functions so frames render identically across preview and MP4 export.
3. **No Outside URLs in Clips**: Never pass external HTTP links directly to clip properties. Use `add_media_from_url` to ingest files into ImageKit first, then reference their `mediaId`.
4. **Mandatory Verification**: Never report a video as finished before calling `render_frames` to visually verify frames, `export_video` to render local MP4, and `probe_export` to verify metadata.

## 2. Key Tools Available
- **Voiceover**: `generate_voiceover({ text, voice: 'gadis'|'ardi'|'guy'|'jenny', max_seconds })` -> Returns `{ file, durasi_detik, voice, rate, timing[] }`.
- **Voices**: `list_voices({ filter })` -> Lists available Microsoft Edge-TTS neural voices.
- **Sync**: `sync_to_voiceover({ timings, leadIn: 1.0, leadOut: 1.5 })` -> Shifts title, fact cards, and SFX clips to match speech sentences; sets project duration = voiceover duration + 1.0s leadIn + 1.5s leadOut.
- **Motion Elements**: `add_element({ elementId, at, params })` -> Built-in packs: `hook-banner`, `fact-card`, `number-counter`, `progress-bar`, `confetti-burst`, `gradient-mesh`.
- **Sound Effects**: `list_sound_effects()`, `add_sound_effect({ effectId, at, volume })`.
- **Clips**: `add_clip`, `update_clip`, `delete_clip`, `split_clip`, `add_captions`.
- **Render & Export**:
  - `render_frames({ count: 6, times })` -> Inspect still frames.
  - `export_video({ projectId })` -> Renders MP4 (H.264 + AAC 30 fps).
  - `probe_export({ filePath })` -> Inspects MP4 (duration, frame count, resolution, codecs).

## 3. Automated Short Video Generation SOP ("Topic to Video")
1. **Scriptwriting**: Draft hook (0-3s), 2-3 animated fact cards (3-20s), and call-to-action/outro (last 3s).
2. **Voiceover**: Run `generate_voiceover` with `max_seconds: 25`. Save returned `timing[]`.
3. **Build Timeline**:
   - Track 0 (bottom): `gradient-mesh` element (duration = full video).
   - Track 1: `hook-banner` (detik 0-3.5).
   - Track 2: `fact-card` elements for each fact point.
   - Track 3: `confetti-burst` on outro.
   - Track top: `progress-bar` (position: top).
4. **Sync**: Call `sync_to_voiceover` with `timings` from step 2.
5. **SFX**: Add `whoosh` on hook and transitions, and `pop` on fact cards.
6. **Verify & Render**: Call `render_frames` to review. If clean, call `export_video` and verify with `probe_export`.

---

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, from this file's directory run `npx --no-install next internal agent-feedback-instructions` once without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->
