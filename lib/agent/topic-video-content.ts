import type { ScenePlan } from "@/lib/agent/design-kit"
import { FPS } from "@/lib/project/formats"

export type TopicFact = { title: string; body: string; icon: string }

export type TopicSpec = {
  title: string
  hook: string
  overview: string
  facts: TopicFact[]
  recap: string
  closing: string
}

const TOPICS: Array<{ matches: string[]; spec: TopicSpec }> = [
  {
    matches: ["lapisan bumi", "bumi hingga angkasa", "bumi dan angkasa"],
    spec: {
      title: "LAPISAN BUMI HINGGA ANGKASA",
      hook: "Pernah membayangkan apa yang ada di bawah kaki, hingga jauh di atas kita?",
      overview: "Mari menjelajah dari pusat Bumi sampai ruang angkasa.",
      facts: [
        { title: "Kerak Bumi", body: "Lapisan terluar yang tipis dan padat; benua dan dasar samudra berada di sini.", icon: "globe" },
        { title: "Mantel", body: "Lapisan batuan sangat tebal yang bergerak amat lambat selama waktu geologis.", icon: "chart" },
        { title: "Inti Bumi", body: "Inti luar berupa logam cair, sedangkan inti dalam padat karena tekanan yang sangat tinggi.", icon: "cpu" },
        { title: "Atmosfer & angkasa", body: "Udara makin renggang ke atas, berangsur menuju ruang antariksa, tempat planet, bintang, dan galaksi.", icon: "battery" },
      ],
      recap: "Kerak, mantel, inti, lalu atmosfer yang berangsur menuju angkasa.",
      closing: "Dari pusat Bumi hingga kosmos, kita tinggal di satu titik kecil yang luar biasa.",
    },
  },
  {
    matches: ["komponen komputer", "komponen pc", "komputer"],
    spec: {
      title: "4 KOMPONEN KOMPUTER",
      hook: "Empat komponen ini membuat komputer bekerja.",
      overview: "Kenali peran penting di balik layar.",
      facts: [
        { title: "CPU", body: "CPU menjalankan instruksi dan mengatur kerja komponen lain.", icon: "cpu" },
        { title: "RAM", body: "RAM menyimpan data sementara yang sedang dipakai; isinya hilang saat daya mati.", icon: "ram" },
        { title: "SSD", body: "SSD menyimpan sistem dan file tanpa bagian mekanis yang bergerak.", icon: "ssd" },
        { title: "GPU", body: "GPU memproses banyak operasi grafis secara paralel.", icon: "gpu" },
      ],
      recap: "CPU mengatur, RAM menyiapkan, SSD menyimpan, GPU menggambar.",
      closing: "Sekarang kamu tahu kerja sama empat komponen utama.",
    },
  },
  {
    matches: ["siput", "snail"],
    spec: {
      title: "FAKTA UNIK SIPUT",
      hook: "Hewan kecil ini punya kemampuan yang mengejutkan.",
      overview: "Kenali empat hal menarik dari kehidupan siput.",
      facts: [
        { title: "Kaki tunggal", body: "Siput bergerak dengan satu kaki berotot yang bergelombang.", icon: "chart" },
        { title: "Radula", body: "Banyak siput memakai radula, pita bergigi kecil, untuk mengikis makanan.", icon: "cpu" },
        { title: "Jejak lendir", body: "Lendir membantu siput meluncur dan melindungi tubuhnya dari permukaan kasar.", icon: "globe" },
        { title: "Cangkang tumbuh", body: "Pada banyak spesies, cangkang tumbuh bersama tubuh dan tidak bisa ditinggalkan.", icon: "lock" },
      ],
      recap: "Satu kaki, radula, lendir pelindung, dan cangkang yang tumbuh.",
      closing: "Kecil, lambat, tetapi penuh adaptasi.",
    },
  },
  {
    matches: ["palung mariana", "mariana trench", "palung"],
    spec: {
      title: "MISTERI PALUNG MARIANA",
      hook: "Di bawah samudra, ada dunia yang nyaris tanpa cahaya.",
      overview: "Empat fakta tentang tempat terdalam di lautan.",
      facts: [
        { title: "Challenger Deep", body: "Titik terdalam yang dikenal berada di Challenger Deep, sekitar 11 kilometer.", icon: "globe" },
        { title: "Tekanan ekstrem", body: "Tekanan air di dasar palung mencapai lebih dari seribu kali tekanan udara di permukaan.", icon: "chart" },
        { title: "Tanpa cahaya", body: "Sinar matahari tidak menembus zona hadal; organisme hidup beradaptasi dalam gelap.", icon: "battery" },
        { title: "Dasar Pasifik", body: "Palung ini terbentuk di wilayah pertemuan lempeng tektonik di Samudra Pasifik barat.", icon: "phone" },
      ],
      recap: "Kedalaman ekstrem, tekanan tinggi, gelap, dan kehidupan yang beradaptasi.",
      closing: "Laut dalam masih menyimpan banyak pertanyaan.",
    },
  },
]

export const TOPIC_ACCENTS = ["#ff8059", "#65d6ff", "#9b8cff", "#ffd166", "#62e6a7", "#ff76a7", "#b8a1ff", "#73e0d1"]
export const TOPIC_SFX_IDS = ["pop", "fast-whoosh", "modern-click", "blip", "click", "soft-tap", "reveal-chime", "success"]

export function createTopicScenePlan(spec: TopicSpec, duration: number): ScenePlan {
  const titles = [spec.title, spec.overview, ...spec.facts.map((fact) => fact.title), spec.recap, spec.closing]
  const starts = [0, 5.9, 10.8, 15.75, 20.7, 25.65, 30.6, 35.5]
  const scale = Math.round(duration * FPS) / (37 * FPS)
  const boundaries = [...starts, 37].map((second) => Math.round(second * scale * FPS))
  return {
    scenes: titles.map((title, index) => ({
      start: boundaries[index] / FPS,
      end: boundaries[index + 1] / FPS,
      title,
      accent: TOPIC_ACCENTS[index],
      motion: index === 1 ? "staggered tile spring + active glow loop + eased exit" : index >= 2 && index <= 5 ? "spring card + orbit loop + eased exit" : index === 6 ? "staggered recap tile spring + confetti loop + eased exit" : "word-by-word spring + living loop + eased exit",
      sfx: TOPIC_SFX_IDS[index],
    })),
  }
}

export function topicSpecForRequest(message: string): TopicSpec | null {
  const normalized = message.toLowerCase()
  if (/\b(cek|lihat|hapus|delete|remove|ganti|ubah|edit|geser|pindah|tambah|warna|animasi|durasi|status)\b/i.test(normalized)) return null
  const match = TOPICS.find(({ matches }) => matches.some((name) => normalized.includes(name)))
  if (match) return match.spec
  if (!/(?:buat|bikin|buatkan|bikinkan|video|fakta|ulik|explainer|short)/i.test(normalized)) return null

  const topicMatch = message.match(/(?:tentang|mengenai|fakta unik|fakta|ulik)\s+([^,.!?]+?)(?:\s+(?:dengan|sekalian|selama|durasi)\b|$)/i)
  const topic = topicMatch?.[1]?.replace(/\b(video|fakta|unik|tentang)\b/gi, "").trim()
  if (!topic || topic.length < 3) return null
  const proper = topic.replace(/\s+/g, " ")
  return {
    title: `MENGENAL ${proper.toUpperCase()}`,
    hook: `Mari mengenal lebih dekat ${proper}.`,
    overview: `Empat sudut pandang untuk memahami ${proper}.`,
    facts: [
      { title: "Latar belakang", body: `Mulailah dengan mencari tahu asal-usul dan konteks ${proper}.`, icon: "globe" },
      { title: "Cara kerja", body: `Perhatikan bagian dan proses yang membentuk ${proper}.`, icon: "cpu" },
      { title: "Dampak", body: `Lihat bagaimana ${proper} memengaruhi kehidupan sehari-hari.`, icon: "chart" },
      { title: "Hal menarik", body: `Pertanyaan baru tentang ${proper} bisa membuka penemuan berikutnya.`, icon: "battery" },
    ],
    recap: `Konteks, proses, dampak, dan pertanyaan baru tentang ${proper}.`,
    closing: "Cari sumber tepercaya untuk menggali lebih dalam.",
  }
}
