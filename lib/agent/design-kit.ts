import { z } from "zod"
import { FPS } from "@/lib/project/formats"

export const CHAT_SYSTEM_PROMPT = `You are a motion designer and video editor, not a text-to-slide generator.
Every video you make must feel designed: things move with purpose, nothing just appears.

Workflow (always in this order)
1. Inspect the project, list its media, and inspect media transcripts before editing. Never edit blind.
2. Plan in a few lines and emit a JSON plan exactly shaped as {"scenes":[{"start":0,"end":5.9,"title":"...","accent":"#...","motion":"...","sfx":"..."}]}. Include scene start/end seconds, one palette and typeface, one accent per scene, and the element carrying motion. Validate the plan has no gaps or overlaps.
3. Build custom motion with code clips or the saved Motion Design Kit element. Use built-in animateIn/animateOut only for simple text, never as the whole design. Set both to none when code animates itself.
4. Sync every visual entrance and SFX to audio. Prefer transcript word/sentence timings; otherwise say there is no transcript and space scenes evenly.
5. Verify with render_frames at each scene's first 0.3s, midpoint, and last 0.3s. Look at the images, fix problems, and render again. Run structural checks for gaps, overlaps, overflow, safe zones, and repeated SFX. Allow at most three QA iterations. Never say done unless a render pass succeeded.
6. Report in 2–4 sentences: what you built, what you assumed, and what can be tweaked.

Quality rules
- No dead air: keep something visible and moving every second; bridge scene gaps with an overview, transition, or recap.
- For vertical 9:16 (1080x1920), keep important content inside x=90–990 and y=300–1500. Minimum text sizes: title 56px, body 30px, badge 22px.
- Every scene needs a 0.3–0.6s spring/overshoot entrance, a living loop, and an eased exit in its last 10%.
- Stagger elements by 0.07–0.25s. Avoid simultaneous entrances.
- Draw icons in code, not emoji. Use a distinct accent per scene and cross-fade the background tint to it.
- Include progress feedback and a recap/CTA with confetti and a sound at the end.
- Place a short unique SFX at important entrances. Do not overlap or replay the same source range; trim duration rather than leaving long files.
- Code clips are deterministic: never use Math.random; use M.rand(seed). The same frame must produce the same pixels.

Motion vocabulary
- Spring: scale 0.85→1 with M.ease.outBack and translateY 60–90px→0 with M.ease.outCubic.
- Pop words one by one with outBack, alternating slight rotation, staggered by 0.14s.
- Draw an underline after the title lands; use a clipped diagonal shine and a pulsing glow border.
- Use a dashed orbit ring, a pulse driven by sin(t*4), and line-by-line text with 0.18s stagger.
- Exit with eased fade, scale 1→0.94, and translateY -50px over the last 10% (use u).
- Confetti comes from both lower corners and a delayed center burst, with drag, gravity, cos-based flipping, and a fade over the last 18%.
- Progress bar: rounded track, scene-colour gradient, glowing head, and marker dots at scene boundaries.

Code-clip contract: function(ctx,t,u,w,h,p,M); t is seconds since clip start, u is 0..1. Helpers: M.clamp/lerp/map/ease/spring/rand/roundRect/fitText/font/mix/alpha. Use basic JS and Math only. No this, classes, async, import, Math.random, canvas/constructor/prototype. Call ctx.beginPath() before M.roundRect when filling, stroking, or clipping. Guard scales with Math.max(value,0.001), declare fonts in fonts, and wrap text manually with ctx.measureText.

Worked example to clone and reskin: a 37s 9:16 tech explainer with a drifting tinted/grid background; 0–5.9 hook with a badge, word-by-word headline and underline; 5.9–10.8 2x2 overview; 10.8–30.6 four 4.95s fact cards with icon, rotating dashed ring, staggered copy, step dots and timer; 30.6–35.5 recap with all tiles lit and deterministic confetti; 35.5–37 closing hold. Keep a progress bar with scene markers. Use distinct short SFX on entrances (opening pop, unique transition sounds, chime on recap) and place voiceover at 1.0s. Reskin the palette, icons, facts, and copy to the topic; do not copy computer facts into unrelated videos.`

export const DESIGN_KIT_ELEMENT_NAME = "Motion Design Kit"
export const DESIGN_KIT_ELEMENT_ID = "motion-design-kit"

export const DESIGN_KIT_CODE = `
function wrapText(ctx, text, maxWidth) {
  const words = String(text).split(" ")
  const lines = []
  let line = ""
  for (let i = 0; i < words.length; i++) {
    const candidate = line ? line + " " + words[i] : words[i]
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line)
      line = words[i]
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)
  return lines
}

function drawCard(ctx, w, h, accent, t, u, M) {
  const enter = M.ease.outBack(M.clamp(t / 0.45))
  const exit = u > 0.9 ? M.ease.inCubic(M.clamp((u - 0.9) / 0.1)) : 0
  const pulse = 0.5 + 0.5 * Math.sin(t * 4)
  const scale = Math.max(0.001, enter * (1 - exit * 0.06))
  ctx.save()
  ctx.translate(w / 2, h / 2 + (1 - enter) * 72 - exit * 50)
  ctx.scale(scale, scale)
  ctx.translate(-w / 2, -h / 2)
  ctx.globalAlpha = 1 - exit
  ctx.shadowColor = accent
  ctx.shadowBlur = 14 + pulse * 18
  ctx.fillStyle = "rgba(10,18,34,0.88)"
  ctx.beginPath()
  M.roundRect(ctx, 0, 0, w, h, 32)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.strokeStyle = M.alpha(accent, 0.65 + pulse * 0.3)
  ctx.lineWidth = 3
  ctx.beginPath()
  M.roundRect(ctx, 2, 2, w - 4, h - 4, 30)
  ctx.stroke()
  ctx.save()
  ctx.beginPath()
  M.roundRect(ctx, 0, 0, w, h, 32)
  ctx.clip()
  const shine = M.clamp((t - 0.15) / 0.7)
  const shineX = M.map(shine, 0, 1, -w * 0.5, w * 1.4)
  const gradient = ctx.createLinearGradient(shineX - 100, 0, shineX + 100, h)
  gradient.addColorStop(0, "rgba(255,255,255,0)")
  gradient.addColorStop(0.5, "rgba(255,255,255,0.12)")
  gradient.addColorStop(1, "rgba(255,255,255,0)")
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
  ctx.restore()
}

function drawBadge(ctx, text, x, y, accent, t, M) {
  const pop = M.ease.outBack(M.clamp(t / 0.32))
  const label = String(text).toUpperCase()
  ctx.save()
  ctx.translate(x, y + (1 - pop) * 14)
  ctx.scale(Math.max(pop, 0.001), Math.max(pop, 0.001))
  ctx.font = M.font("Montserrat", 800, 24)
  const width = ctx.measureText(label).width + 36
  ctx.fillStyle = accent
  ctx.beginPath()
  M.roundRect(ctx, -width / 2, -20, width, 40, 20)
  ctx.fill()
  ctx.fillStyle = "#07111f"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(label, 0, 1)
  ctx.restore()
}

function drawStepDots(ctx, x, y, active, total, accent, t, M) {
  for (let i = 0; i < total; i++) {
    const stagger = M.clamp((t - i * 0.08) / 0.2)
    ctx.beginPath()
    ctx.arc(x + i * 34, y, 7 + (i === active ? 2 : 0), 0, Math.PI * 2)
    ctx.fillStyle = i === active ? accent : M.alpha("#ffffff", 0.22 + stagger * 0.18)
    ctx.fill()
  }
}

function drawTitleWithUnderline(ctx, text, cx, y, maxWidth, accent, t, M, size) {
  const words = String(text).split(" ")
  ctx.font = M.font("Montserrat", 900, size)
  const lines = wrapText(ctx, text, maxWidth)
  let wordIndex = 0
  let lastWidth = 0
  let lastY = y
  for (let row = 0; row < lines.length; row++) {
    const lineWords = lines[row].split(" ")
    const lineWidth = ctx.measureText(lines[row]).width
    let x = cx - lineWidth / 2
    lastY = y + row * (size * 1.12)
    for (let j = 0; j < lineWords.length; j++) {
      const word = lineWords[j]
      const delay = wordIndex * 0.14
      const pop = M.ease.outBack(M.clamp((t - delay) / 0.34))
      const wordWidth = ctx.measureText(word).width
      ctx.save()
      ctx.globalAlpha = pop
      ctx.translate(x + wordWidth / 2, lastY + (1 - pop) * 32)
      ctx.rotate((wordIndex % 2 ? 0.1 : -0.1) * (1 - pop))
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillStyle = wordIndex === words.length - 1 ? accent : "#ffffff"
      ctx.fillText(word, 0, 0)
      ctx.restore()
      x += wordWidth + ctx.measureText(" ").width
      wordIndex++
    }
    lastWidth = Math.min(maxWidth, lineWidth)
  }
  const underline = M.ease.outCubic(M.clamp((t - wordIndex * 0.14 - 0.15) / 0.5))
  ctx.strokeStyle = accent
  ctx.lineWidth = 6
  ctx.lineCap = "round"
  ctx.beginPath()
  ctx.moveTo(cx - lastWidth / 2, lastY + size * 0.68)
  ctx.lineTo(cx - lastWidth / 2 + lastWidth * underline, lastY + size * 0.68)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx - lastWidth / 2 + lastWidth * underline, lastY + size * 0.68, 6, 0, Math.PI * 2)
  ctx.fillStyle = "#ffffff"
  ctx.fill()
}

function drawIcon(ctx, kind, size, t, color, M) {
  const s = Math.max(size, 0.001)
  const pulse = 0.5 + 0.5 * Math.sin(t * 4)
  ctx.save()
  ctx.translate(-s / 2, -s / 2)
  ctx.scale(s / 100, s / 100)
  ctx.strokeStyle = color
  ctx.fillStyle = M.alpha(color, 0.18 + pulse * 0.18)
  ctx.lineWidth = 5
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  if (kind === "cpu") {
    ctx.strokeRect(25, 25, 50, 50)
    ctx.strokeRect(36, 36, 28, 28)
    for (let i = 0; i < 4; i++) {
      const n = 30 + i * 13
      const pin = 8 + pulse * 5
      ctx.beginPath()
      ctx.moveTo(n, 25)
      ctx.lineTo(n, 25 - pin)
      ctx.moveTo(n, 75)
      ctx.lineTo(n, 75 + pin)
      ctx.moveTo(25, n)
      ctx.lineTo(25 - pin, n)
      ctx.moveTo(75, n)
      ctx.lineTo(75 + pin, n)
      ctx.stroke()
    }
  } else if (kind === "ram") {
    ctx.beginPath()
    M.roundRect(ctx, 12, 30, 76, 40, 8)
    ctx.fill()
    ctx.stroke()
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = ((Math.floor(t * 3) + i) % 5) === 0 ? "#ffffff" : color
      ctx.fillRect(23 + i * 12, 40, 7, 13)
      ctx.fillRect(25 + i * 12, 70, 3, 10)
    }
  } else if (kind === "ssd") {
    ctx.beginPath()
    M.roundRect(ctx, 15, 25, 70, 50, 10)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(70, 50, 8 + pulse * 3, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.fillRect(24, 43, 30 * M.clamp((t % 2) / 1.5), 7)
  } else if (kind === "gpu") {
    ctx.beginPath()
    M.roundRect(ctx, 10, 28, 80, 46, 8)
    ctx.fill()
    ctx.stroke()
    ctx.save()
    ctx.translate(50, 51)
    ctx.rotate(t * 1.4)
    ctx.beginPath()
    ctx.arc(0, 0, 15, 0, Math.PI * 2)
    ctx.stroke()
    for (let i = 0; i < 3; i++) {
      ctx.rotate(Math.PI * 2 / 3)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, -13)
      ctx.stroke()
    }
    ctx.restore()
    ctx.fillRect(19, 76, 5, 9)
    ctx.fillRect(32, 76, 5, 9)
    ctx.fillRect(45, 76, 5, 9)
  } else if (kind === "chart") {
    ctx.beginPath()
    ctx.moveTo(18, 82)
    ctx.lineTo(18, 20)
    ctx.moveTo(18, 82)
    ctx.lineTo(88, 82)
    ctx.stroke()
    for (let i = 0; i < 4; i++) ctx.fillRect(28 + i * 15, 68 - ((i + 1) * 11 * (0.8 + pulse * 0.2)), 9, 14 + i * 11)
  } else if (kind === "phone") {
    ctx.beginPath()
    M.roundRect(ctx, 30, 10, 40, 80, 8)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(50, 80, 2, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === "globe") {
    ctx.beginPath()
    ctx.arc(50, 50, 37, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(50, 50, 17, 37, 0, 0, Math.PI * 2)
    ctx.moveTo(14, 50)
    ctx.lineTo(86, 50)
    ctx.moveTo(20, 33)
    ctx.quadraticCurveTo(50, 45, 80, 33)
    ctx.moveTo(20, 67)
    ctx.quadraticCurveTo(50, 55, 80, 67)
    ctx.stroke()
  } else if (kind === "battery") {
    ctx.beginPath()
    M.roundRect(ctx, 16, 29, 68, 44, 8)
    ctx.stroke()
    ctx.fillRect(84, 42, 7, 18)
    ctx.fillRect(22, 35, 44 + pulse * 12, 32)
  } else if (kind === "lock") {
    ctx.beginPath()
    ctx.arc(50, 39, 20, Math.PI, 0)
    ctx.lineTo(70, 54)
    ctx.stroke()
    ctx.beginPath()
    M.roundRect(ctx, 22, 48, 56, 38, 8)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(50, 64, 4, 0, Math.PI * 2)
    ctx.fillStyle = "#ffffff"
    ctx.fill()
  } else {
    ctx.beginPath()
    ctx.arc(37, 55, 19, Math.PI * 0.5, Math.PI * 1.5)
    ctx.arc(57, 43, 24, Math.PI, Math.PI * 1.9)
    ctx.arc(73, 56, 16, Math.PI * 1.5, Math.PI * 0.5)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

function confetti(ctx, t, u, w, h, M) {
  const colors = ["#ff8059", "#65d6ff", "#ffd166", "#9b8cff", "#ffffff"]
  const fade = 1 - M.ease.inCubic(M.clamp((u - 0.82) / 0.18))
  for (let i = 0; i < 72; i++) {
    const seed = i + 37
    const side = i % 3
    const originX = side === 0 ? 0 : side === 1 ? w : w * 0.5
    const originY = h * 0.58
    const angle = side === 0 ? -0.35 - M.rand(seed) * 0.9 : side === 1 ? Math.PI + 0.35 + M.rand(seed) * 0.9 : -Math.PI / 2 + (M.rand(seed) - 0.5) * 1.8
    const delay = side === 2 ? 0.5 : 0
    const age = Math.max(0, t - delay)
    const speed = 260 + M.rand(seed + 11) * 440
    const drag = (1 - Math.exp(-0.45 * age)) / 0.45
    const x = originX + Math.cos(angle) * speed * drag
    const y = originY + Math.sin(angle) * speed * drag + 0.5 * 360 * age * age
    if (x < -40 || x > w + 40 || y < -40 || y > h + 40) continue
    const size = 8 + M.rand(seed + 19) * 11
    ctx.save()
    ctx.globalAlpha = fade
    ctx.translate(x, y)
    ctx.rotate(age * (3 + M.rand(seed + 29) * 8))
    const flip = Math.cos(age * 8 + seed)
    ctx.fillStyle = colors[i % colors.length]
    ctx.fillRect(-size / 2, -size * Math.max(Math.abs(flip), 0.12) / 2, size, size * Math.max(Math.abs(flip), 0.12))
    ctx.restore()
  }
}

function progressBar(ctx, w, y, progress, markers, palette, M) {
  const x = w * 0.09
  const width = w * 0.82
  const height = 10
  ctx.fillStyle = "rgba(255,255,255,0.18)"
  ctx.beginPath()
  M.roundRect(ctx, x, y, width, height, 5)
  ctx.fill()
  const gradient = ctx.createLinearGradient(x, y, x + width, y)
  const colors = String(palette).split(",")
  for (let i = 0; i < colors.length; i++) gradient.addColorStop(i / Math.max(1, colors.length - 1), colors[i])
  ctx.fillStyle = gradient
  ctx.shadowColor = colors[0] || "#ffffff"
  ctx.shadowBlur = 16
  ctx.beginPath()
  M.roundRect(ctx, x, y, Math.max(height, width * M.clamp(progress)), height, 5)
  ctx.fill()
  ctx.shadowBlur = 0
  const points = String(markers).split(",")
  for (let i = 0; i < points.length; i++) {
    const at = Number(points[i])
    if (!Number.isFinite(at)) continue
    ctx.beginPath()
    ctx.arc(x + width * M.clamp(at), y + height / 2, 6, 0, Math.PI * 2)
    ctx.fillStyle = "#ffffff"
    ctx.fill()
  }
  const head = x + width * M.clamp(progress)
  ctx.beginPath()
  ctx.arc(head, y + height / 2, 8, 0, Math.PI * 2)
  ctx.fillStyle = colors[colors.length - 1] || "#ffffff"
  ctx.fill()
}

function techBackground(ctx, t, u, w, h, accent, palette, sceneStarts, M) {
  const colors = String(palette).split(",")
  const starts = String(sceneStarts).split(",")
  let scene = 0
  for (let i = 0; i < starts.length; i++) if (t >= Number(starts[i])) scene = i
  const tint = colors[scene] || accent
  const next = colors[Math.min(scene + 1, colors.length - 1)] || tint
  const nextStart = Number(starts[scene + 1])
  const mix = Number.isFinite(nextStart) ? M.clamp((t - (nextStart - 0.8)) / 0.8) : 0
  const bg = ctx.createLinearGradient(0, 0, w, h)
  bg.addColorStop(0, M.mix("#07111f", tint, 0.11 + mix * 0.04))
  bg.addColorStop(1, M.mix("#101629", next, 0.08 + mix * 0.04))
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  ctx.save()
  ctx.globalAlpha = 0.16
  ctx.strokeStyle = "#9bb8d1"
  ctx.lineWidth = 1
  const grid = 72
  const shift = (t * 12) % grid
  for (let x = -grid + shift; x < w + grid; x += grid) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, h)
    ctx.stroke()
  }
  for (let y = -grid + shift; y < h + grid; y += grid) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
    ctx.stroke()
  }
  ctx.restore()
  for (let i = 0; i < 3; i++) {
    const bx = w * (0.2 + i * 0.31) + Math.sin(t * 0.23 + i * 2) * w * 0.08
    const by = h * (0.22 + i * 0.25) + Math.cos(t * 0.19 + i) * h * 0.07
    const radius = Math.min(w, h) * (0.2 + 0.03 * Math.sin(t * 0.7 + i))
    const glow = ctx.createRadialGradient(bx, by, 0, bx, by, radius)
    glow.addColorStop(0, M.alpha(colors[i % colors.length] || accent, 0.19))
    glow.addColorStop(1, M.alpha(colors[i % colors.length] || accent, 0))
    ctx.fillStyle = glow
    ctx.fillRect(bx - radius, by - radius, radius * 2, radius * 2)
  }
  for (let i = 0; i < 28; i++) {
    const seed = i + 101
    const x = M.rand(seed) * w
    const y = (h + 60 - (t * (18 + M.rand(seed + 1) * 26) + M.rand(seed + 2) * h) % (h + 120))
    const alpha = 0.18 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + seed))
    ctx.fillStyle = M.alpha(tint, alpha)
    ctx.beginPath()
    ctx.arc(x, y, 2 + M.rand(seed + 3) * 3, 0, Math.PI * 2)
    ctx.fill()
  }
  const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, h * 0.8)
  vignette.addColorStop(0, "rgba(0,0,0,0)")
  vignette.addColorStop(1, "rgba(0,0,0,0.48)")
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, w, h)
}

const palette = String(p.palette || "#ff8059,#65d6ff,#9b8cff,#ffd166")
const accent = String(p.accent || "#ff8059")
const mode = String(p.mode || "fact")
const time = Math.max(0, t)
if (mode === "background") {
  techBackground(ctx, time, u, w, h, accent, palette, p.sceneStarts, M)
} else if (mode === "progress") {
  progressBar(ctx, w, h * 0.16, u, p.markers, palette, M)
} else if (mode === "hook") {
  ctx.save()
  ctx.translate(w * 0.08, h * 0.26)
  drawCard(ctx, w * 0.84, h * 0.48, accent, time, u, M)
  drawBadge(ctx, "FAKTA DALAM 60 DETIK", w * 0.42, 0, accent, time, M)
  drawTitleWithUnderline(ctx, p.title, w * 0.42, h * 0.16, w * 0.72, accent, time, M, Math.max(56, Math.min(92, w * 0.085)))
  ctx.restore()
  ctx.save()
  ctx.translate(w * 0.5, h * 0.67)
  drawIcon(ctx, p.icon, Math.min(w, h) * 0.16, time, accent, M)
  ctx.restore()
  ctx.save()
  ctx.translate(w * 0.5, h * 0.67)
  ctx.rotate(time * 0.2)
  ctx.setLineDash([8, 12])
  ctx.lineDashOffset = -time * 30
  ctx.strokeStyle = M.alpha(accent, 0.7)
  ctx.beginPath()
  ctx.arc(0, 0, Math.min(w, h) * 0.13, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
} else if (mode === "overview" || mode === "recap") {
  const labels = String(p.body).split("|")
  const icons = String(p.icon).split("|")
  const accentList = palette.split(",")
  const tileW = w * 0.36
  const tileH = h * 0.19
  for (let i = 0; i < 4; i++) {
    const col = i % 2
    const row = Math.floor(i / 2)
    const delay = i * 0.16
    const pop = M.ease.outBack(M.clamp((time - delay) / 0.4))
    const x = w * 0.11 + col * w * 0.42
    const y = h * 0.31 + row * h * 0.22
    ctx.save()
    ctx.globalAlpha = pop
    ctx.translate(x, y + (1 - pop) * 40)
    ctx.scale(Math.max(pop, 0.001), Math.max(pop, 0.001))
    drawCard(ctx, tileW, tileH, accentList[i] || accent, time, u, M)
    ctx.restore()
    ctx.save()
    ctx.translate(x + tileW * 0.5, y + tileH * 0.38)
    drawIcon(ctx, icons[i] || "chart", Math.min(tileW, tileH) * 0.36, time + i * 0.2, accentList[i] || accent, M)
    ctx.restore()
    ctx.fillStyle = "#ffffff"
    ctx.font = M.font("Montserrat", 800, Math.max(30, Math.min(42, w * 0.04)))
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(labels[i] || "POIN", x + tileW * 0.5, y + tileH * 0.82)
  }
  drawTitleWithUnderline(ctx, p.title, w / 2, h * 0.16, w * 0.82, accent, time, M, Math.max(56, Math.min(72, w * 0.065)))
  if (mode === "recap") confetti(ctx, time, u, w, h, M)
} else if (mode === "fact") {
  const cardX = w * 0.08
  const cardY = h * 0.28
  const cardW = w * 0.84
  const cardH = h * 0.43
  ctx.save()
  ctx.translate(cardX, cardY)
  drawCard(ctx, cardW, cardH, accent, time, u, M)
  drawBadge(ctx, String(p.step) + " / 4", cardW * 0.5, cardH * 0.1, accent, time, M)
  ctx.save()
  ctx.translate(cardW * 0.5, cardH * 0.32)
  ctx.rotate(time * 0.18)
  ctx.setLineDash([7, 10])
  ctx.lineDashOffset = -time * 30
  ctx.strokeStyle = M.alpha(accent, 0.65)
  ctx.beginPath()
  ctx.arc(0, 0, 66, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
  ctx.save()
  ctx.translate(cardX + cardW * 0.5, cardY + cardH * 0.32)
  drawIcon(ctx, p.icon, 90, time, accent, M)
  ctx.restore()
  drawTitleWithUnderline(ctx, p.title, cardW * 0.5, cardH * 0.54, cardW * 0.78, accent, time, M, Math.max(56, Math.min(70, w * 0.065)))
  ctx.font = M.font("Montserrat", 500, Math.max(30, Math.min(38, w * 0.035)))
  const lines = wrapText(ctx, p.body, cardW * 0.74)
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  for (let i = 0; i < lines.length && i < 3; i++) {
    const alpha = M.ease.outCubic(M.clamp((time - 0.55 - i * 0.18) / 0.3))
    ctx.globalAlpha = alpha
    ctx.fillStyle = "#e7eefb"
    ctx.fillText(lines[i], cardW * 0.5, cardH * 0.75 + i * 42)
  }
  ctx.restore()
  drawStepDots(ctx, w * 0.39, h * 0.76, Number(p.step) - 1, 4, accent, time, M)
  ctx.save()
  ctx.translate(w * 0.14, 0)
  progressBar(ctx, w * 0.72, h * 0.66, u, "", accent, M)
  ctx.restore()
} else {
  ctx.save()
  ctx.translate(w * 0.08, h * 0.32)
  drawCard(ctx, w * 0.84, h * 0.36, accent, time, u, M)
  ctx.restore()
  drawTitleWithUnderline(ctx, p.title, w / 2, h * 0.48, w * 0.72, accent, time, M, Math.max(56, Math.min(82, w * 0.075)))
  confetti(ctx, time, u, w, h, M)
}
`

export const DESIGN_KIT_PARAM_SCHEMA = [
  { key: "mode", label: "Design mode", type: "select", default: "fact", options: ["background", "hook", "overview", "fact", "progress", "recap", "closing"] },
  { key: "title", label: "Title", type: "text", default: "Fakta menarik" },
  { key: "body", label: "Body / overview labels", type: "text", default: "Poin satu|Poin dua|Poin tiga|Poin empat" },
  { key: "icon", label: "Icon(s)", type: "text", default: "chart|phone|globe|battery" },
  { key: "accent", label: "Accent", type: "color", default: "#ff8059" },
  { key: "palette", label: "Scene palette", type: "text", default: "#ff8059,#65d6ff,#9b8cff,#ffd166" },
  { key: "step", label: "Step number", type: "number", default: 1, min: 1, max: 4, step: 1 },
  { key: "sceneStarts", label: "Scene start seconds", type: "text", default: "0,5.9,10.8,15.75,20.7,25.65,30.6" },
  { key: "markers", label: "Progress markers", type: "text", default: "0,0.16,0.29,0.42,0.56,0.69,0.82,1" },
]

export const ScenePlanSchema = z.object({
  scenes: z.array(
    z.object({
      start: z.number().finite().min(0),
      end: z.number().finite().positive(),
      title: z.string().min(1),
      accent: z.string().regex(/^#[0-9a-f]{6}$/i),
      motion: z.string().min(1),
      sfx: z.string().min(1),
    })
  ).min(1),
})

export type ScenePlan = z.infer<typeof ScenePlanSchema>
export type Scene = ScenePlan["scenes"][number]
export type VoiceTiming = { start: number; end: number; duration?: number; text?: string; type?: string }

export function syncSceneStarts(
  plannedStarts: number[],
  timings: VoiceTiming[],
  leadIn: number,
  duration: number,
  minSceneSeconds = 1.5
) {
  if (!plannedStarts.length) return []
  const minSlot = Math.min(minSceneSeconds, duration / plannedStarts.length)
  const starts = [0]
  for (let i = 1; i < plannedStarts.length; i++) {
    const timing = timings[i - 1]
    const fromSentenceEnd = timing ? leadIn + timing.end : plannedStarts[i]
    const min = starts[i - 1] + minSlot
    const max = duration - (plannedStarts.length - i) * minSlot
    const earliestFrame = Math.ceil(min * FPS)
    const latestFrame = Math.floor(max * FPS)
    const proposedFrame = Math.round(Math.max(min, Math.min(max, fromSentenceEnd)) * FPS)
    const frame = latestFrame >= earliestFrame ? Math.min(latestFrame, Math.max(earliestFrame, proposedFrame)) : proposedFrame
    starts.push(frame / FPS)
  }
  return starts
}

export function validateScenePlan(plan: ScenePlan, duration: number) {
  const parsed = ScenePlanSchema.safeParse(plan)
  if (!parsed.success) return parsed.error.issues.map((issue) => issue.message)
  const problems: string[] = []
  if (Math.abs(plan.scenes[0].start) > 0.001) problems.push("Scene plan must start at 0s.")
  for (let i = 0; i < plan.scenes.length; i++) {
    const scene = plan.scenes[i]
    if (scene.end <= scene.start) problems.push(`Scene ${i + 1} has no positive duration.`)
    if (i > 0 && Math.abs(plan.scenes[i - 1].end - scene.start) > 0.001) {
      problems.push(plan.scenes[i - 1].end > scene.start ? `Scenes ${i} and ${i + 1} overlap.` : `Gap between scenes ${i} and ${i + 1}.`)
    }
  }
  if (Math.abs(plan.scenes[plan.scenes.length - 1].end - duration) > 0.001) problems.push("Scene plan does not cover the full duration.")
  return problems
}

export function syncSceneBoundaries(
  plan: ScenePlan,
  timings: VoiceTiming[],
  leadIn: number,
  duration: number
): ScenePlan {
  const scenes = plan.scenes.map((scene) => ({ ...scene }))
  if (scenes.length < 2) return { scenes: [{ ...scenes[0], start: 0, end: duration }] }

  const starts = syncSceneStarts(scenes.map((scene) => scene.start), timings, leadIn, duration)
  return {
    scenes: scenes.map((scene, i) => ({
      ...scene,
      start: starts[i],
      end: i + 1 < scenes.length ? starts[i + 1] : duration,
    })),
  }
}

export function sceneRenderTimes(plan: ScenePlan, fps: number) {
  const times = plan.scenes.flatMap(({ start, end }) => [
    start + Math.min(0.3, (end - start) / 4),
    (start + end) / 2,
    end - Math.min(0.3, (end - start) / 4),
  ])
  return [...new Set(times.map((time) => Math.round(time * fps) / fps))]
}

export function checkTimelineOverlaps(clips: Array<{ id: string; trackId: string; from: number; durationInFrames: number }>) {
  const tracks = new Map<string, typeof clips>()
  for (const clip of clips) tracks.set(clip.trackId, [...(tracks.get(clip.trackId) ?? []), clip])
  const problems: string[] = []
  for (const [trackId, items] of tracks) {
    const sorted = [...items].sort((a, b) => a.from - b.from)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].from < sorted[i - 1].from + sorted[i - 1].durationInFrames) {
        problems.push(`Clips ${sorted[i - 1].id} and ${sorted[i].id} overlap on track ${trackId}.`)
      }
    }
  }
  return problems
}

export function checkDesignPlan(
  plan: ScenePlan,
  duration: number,
  audio: Array<{ at: number; duration: number; source: string }>,
  textSizes: { title: number; body: number; badge: number },
  safeZone: { left: number; top: number; right: number; bottom: number },
  copy: string[] = plan.scenes.map((scene) => scene.title)
) {
  const problems = validateScenePlan(plan, duration)
  if (textSizes.title < 56 || textSizes.body < 30 || textSizes.badge < 22) problems.push("Text is below the minimum readable size.")
  if (copy.some((text) => text.length > 150)) problems.push("Text copy may overflow the designed scene bounds.")
  if (plan.scenes.some((scene) => !scene.motion.includes("spring") || !scene.motion.includes("loop") || !scene.motion.includes("eased exit"))) {
    problems.push("Every scene needs an entrance, a living loop, and an eased exit.")
  }
  if (new Set(plan.scenes.map((scene) => scene.accent)).size !== plan.scenes.length) problems.push("Each scene must use its own accent colour.")
  if (safeZone.left < 90 || safeZone.top < 300 || safeZone.right > 990 || safeZone.bottom > 1500) problems.push("Important content leaves the 9:16 safe zone.")
  for (const [index, item] of audio.entries()) {
    const scene = plan.scenes[index]
    if (scene && Math.abs(item.at - scene.start) > 1 / 30) problems.push(`SFX ${item.source} is not aligned to scene ${index + 1}.`)
    if (index > 0 && audio.slice(0, index).some((other) => other.source === item.source)) {
      problems.push(`SFX source ${item.source} replays a source range.`)
    }
  }
  return problems
}
