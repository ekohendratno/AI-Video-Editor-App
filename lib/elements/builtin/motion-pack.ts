import type { ElementDef } from "@/lib/elements/types"

/**
 * 1. Hook Banner
 * Banner pembuka video shorts/reels yang menarik perhatian dengan badge dan headline tebal.
 */
export const hookBanner: ElementDef = {
  id: "hook-banner",
  name: "Hook Banner",
  category: "callouts",
  layout: "callout",
  defaultDurationInFrames: 120,
  fonts: ["Montserrat"],
  paramSchema: [
    { key: "badge", label: "Badge Teks", type: "text", default: "TAHUKAH KAMU?" },
    { key: "headline", label: "Headline Hook", type: "text", default: "Fakta Ini Jarang Diketahui Orang!" },
    { key: "accentColor", label: "Warna Aksen", type: "color", default: "#ff0055" },
    { key: "textColor", label: "Warna Teks", type: "color", default: "#ffffff" },
    { key: "bg", label: "Warna Latar", type: "color", default: "rgba(15, 15, 25, 0.88)" },
    { key: "radius", label: "Radius Sudut (%)", type: "number", default: 12, min: 0, max: 50, step: 1 },
  ],
  defaultParams: {},
  createdBy: "builtin",
  code: `
const r = Math.min(w, h) * (p.radius / 100)

// Animasi pop masuk deterministik
const enter = M.clamp(t / 0.3)
const scale = M.ease.outBack(enter)

ctx.save()
ctx.translate(w / 2, h / 2)
ctx.scale(scale, scale)
ctx.translate(-w / 2, -h / 2)

// Card backdrop
ctx.fillStyle = p.bg
ctx.shadowColor = p.accentColor
ctx.shadowBlur = 30 * M.clamp(t / 0.5)
ctx.beginPath()
ctx.roundRect(0, 0, w, h, r)
ctx.fill()
ctx.shadowBlur = 0

// Badge kecil di atas
const badgeText = String(p.badge).toUpperCase()
const badgeH = h * 0.22
const badgeW = Math.min(w * 0.65, badgeText.length * 16 + 30)
const badgeX = (w - badgeW) / 2
const badgeY = h * 0.16

ctx.fillStyle = p.accentColor
ctx.beginPath()
ctx.roundRect(badgeX, badgeY, badgeW, badgeH, badgeH / 2)
ctx.fill()

ctx.fillStyle = "#ffffff"
ctx.font = M.font("Montserrat", 800, badgeH * 0.55)
ctx.textAlign = "center"
ctx.textBaseline = "middle"
ctx.fillText(badgeText, w / 2, badgeY + badgeH / 2)

// Headline teks utama
const headline = String(p.headline)
ctx.fillStyle = p.textColor
ctx.font = M.font("Montserrat", 800, Math.min(h * 0.26, (w / (headline.length || 1)) * 1.8))
ctx.fillText(headline, w / 2, h * 0.68)

ctx.restore()
`,
}

/**
 * 2. Fact Card (Kartu Fakta)
 * Kartu fakta bernomor (misal: "FAKTA 1/4") dengan judul dan isi poin.
 */
export const factCard: ElementDef = {
  id: "fact-card",
  name: "Fact Card",
  category: "callouts",
  layout: "callout",
  defaultDurationInFrames: 135,
  fonts: ["Montserrat"],
  paramSchema: [
    { key: "step", label: "Nomor Fakta", type: "text", default: "FAKTA 1/4" },
    { key: "title", label: "Judul Poin", type: "text", default: "Sangat Berharga di Zaman Kuno" },
    { key: "subtitle", label: "Deskripsi", type: "text", default: "Pernah digunakan sebagai mata uang untuk tentara Romawi." },
    { key: "badgeColor", label: "Warna Badge", type: "color", default: "#facc15" },
    { key: "cardBg", label: "Background Card", type: "color", default: "rgba(20, 20, 32, 0.92)" },
    { key: "textColor", label: "Warna Teks", type: "color", default: "#ffffff" },
  ],
  defaultParams: {},
  createdBy: "builtin",
  code: `
const r = 24
const enter = M.clamp(t / 0.35)
const slideY = (1 - M.ease.outCubic(enter)) * 60

ctx.save()
ctx.translate(0, slideY)
ctx.globalAlpha = enter

// Card border glow
ctx.shadowColor = p.badgeColor
ctx.shadowBlur = 24
ctx.fillStyle = p.cardBg
ctx.beginPath()
ctx.roundRect(0, 0, w, h, r)
ctx.fill()

ctx.strokeStyle = p.badgeColor
ctx.lineWidth = 3
ctx.stroke()
ctx.shadowBlur = 0

// Step badge (kiri atas)
const stepText = String(p.step).toUpperCase()
const badgePadX = 18
const badgeH = 34
ctx.font = M.font("Montserrat", 800, 16)
const stepW = ctx.measureText(stepText).width + badgePadX * 2

ctx.fillStyle = p.badgeColor
ctx.beginPath()
ctx.roundRect(28, 26, stepW, badgeH, 17)
ctx.fill()

ctx.fillStyle = "#111827"
ctx.textAlign = "center"
ctx.textBaseline = "middle"
ctx.fillText(stepText, 28 + stepW / 2, 26 + badgeH / 2)

// Judul fakta
ctx.fillStyle = p.textColor
ctx.font = M.font("Montserrat", 800, Math.min(36, w * 0.055))
ctx.textAlign = "left"
ctx.fillText(String(p.title), 30, 96)

// Subtitle / keterangan
ctx.fillStyle = "rgba(255, 255, 255, 0.85)"
ctx.font = M.font("Montserrat", 500, Math.min(22, w * 0.038))
ctx.fillText(String(p.subtitle), 30, 142)

ctx.restore()
`,
}

/**
 * 3. Number Counter
 * Angka counter animasi menghitung naik secara halus dari fromNumber ke toNumber.
 */
export const numberCounter: ElementDef = {
  id: "number-counter",
  name: "Number Counter",
  category: "callouts",
  layout: "callout",
  defaultDurationInFrames: 90,
  fonts: ["Montserrat"],
  paramSchema: [
    { key: "fromNumber", label: "Mulai dari", type: "number", default: 0 },
    { key: "toNumber", label: "Target Angka", type: "number", default: 100 },
    { key: "prefix", label: "Awalan (Prefix)", type: "text", default: "" },
    { key: "suffix", label: "Akhiran (Suffix)", type: "text", default: "%" },
    { key: "label", label: "Keterangan Bawah", type: "text", default: "Pertumbuhan" },
    { key: "color", label: "Warna Angka", type: "color", default: "#38bdf8" },
  ],
  defaultParams: {},
  createdBy: "builtin",
  code: `
const progress = M.clamp(t / 1.5)
const easeVal = M.ease.outCubic(progress)
const currentVal = Math.round(p.fromNumber + (p.toNumber - p.fromNumber) * easeVal)
const displayText = (p.prefix || "") + currentVal.toLocaleString("id-ID") + (p.suffix || "")

ctx.save()
ctx.textAlign = "center"
ctx.textBaseline = "middle"

// Number
ctx.fillStyle = p.color
ctx.shadowColor = p.color
ctx.shadowBlur = 20 * progress
ctx.font = M.font("Montserrat", 900, Math.min(h * 0.55, w * 0.25))
ctx.fillText(displayText, w / 2, h * 0.42)
ctx.shadowBlur = 0

// Label text bawah
if (p.label) {
  ctx.fillStyle = "#ffffff"
  ctx.font = M.font("Montserrat", 600, Math.min(h * 0.22, w * 0.08))
  ctx.fillText(String(p.label).toUpperCase(), w / 2, h * 0.82)
}

ctx.restore()
`,
}

/**
 * 4. Progress Bar
 * Bar progres animasi yang bergerak dari 0% ke 100% seiring berjalannya klip.
 */
export const progressBar: ElementDef = {
  id: "progress-bar",
  name: "Progress Bar",
  category: "callouts",
  layout: "full",
  defaultDurationInFrames: 300,
  fonts: ["Montserrat"],
  paramSchema: [
    { key: "color", label: "Warna Bar", type: "color", default: "#f97316" },
    { key: "bgTrack", label: "Warna Rel (Track)", type: "color", default: "rgba(255, 255, 255, 0.15)" },
    { key: "barHeight", label: "Tinggi Bar (px)", type: "number", default: 8, min: 2, max: 40, step: 1 },
    { key: "position", label: "Posisi (top/bottom)", type: "text", default: "top" },
  ],
  defaultParams: {},
  createdBy: "builtin",
  code: `
const duration = 10
const progress = M.clamp(t / duration)
const barH = Number(p.barHeight) || 8
const barY = String(p.position).toLowerCase() === "bottom" ? h - barH : 0

ctx.save()
// Track latar
ctx.fillStyle = p.bgTrack
ctx.fillRect(0, barY, w, barH)

// Bar berjalan
const currentW = w * progress
ctx.fillStyle = p.color
ctx.shadowColor = p.color
ctx.shadowBlur = 10
ctx.fillRect(0, barY, currentW, barH)
ctx.restore()
`,
}

/**
 * 5. Confetti Burst
 * Partikel konfeti berhamburan dengan gerakan gravitasi 100% deterministik, TANPA random().
 */
export const confettiBurst: ElementDef = {
  id: "confetti-burst",
  name: "Confetti Burst",
  category: "callouts",
  layout: "full",
  defaultDurationInFrames: 120,
  fonts: [],
  paramSchema: [
    { key: "particleCount", label: "Jumlah Partikel", type: "number", default: 60, min: 20, max: 120, step: 5 },
    { key: "gravity", label: "Kecepatan Jatuh", type: "number", default: 350, min: 100, max: 800, step: 50 },
  ],
  defaultParams: {},
  createdBy: "builtin",
  code: `
const colors = ["#ff0055", "#00ddff", "#ffdd00", "#00ff66", "#aa00ff", "#ffffff"]
const count = Math.min(100, Math.max(10, Number(p.particleCount) || 60))
const grav = Number(p.gravity) || 350

ctx.save()

// Pseudo-random deterministik murni berdasarkan indeks partikel (TIDAK ADA random)
for (let i = 0; i < count; i++) {
  const seedX = Math.sin(i * 12.9898) * 43758.5453
  const seedSpeed = Math.sin(i * 78.233) * 43758.5453
  const seedAngle = Math.sin(i * 45.164) * 43758.5453
  const seedSize = Math.sin(i * 91.341) * 43758.5453

  const fracX = seedX - Math.floor(seedX)
  const fracSpeed = seedSpeed - Math.floor(seedSpeed)
  const fracAngle = seedAngle - Math.floor(seedAngle)
  const fracSize = seedSize - Math.floor(seedSize)

  const initialX = w * (0.2 + fracX * 0.6)
  const initialY = h * 0.35

  const angle = (fracAngle - 0.5) * Math.PI * 1.6 - Math.PI / 2
  const speed = 250 + fracSpeed * 350

  const vx = Math.cos(angle) * speed
  const vy = Math.sin(angle) * speed

  const x = initialX + vx * t
  const y = initialY + vy * t + 0.5 * grav * t * t

  const rot = t * (5 + fracSpeed * 8)
  const size = 10 + fracSize * 14
  const color = colors[i % colors.length]

  if (y < h + 50) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rot)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(-size / 2, -size / 4, size, size / 2, 2)
    ctx.fill()
    ctx.restore()
  }
}

ctx.restore()
`,
}
