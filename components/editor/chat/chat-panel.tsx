"use client"

import {
  FileImageIcon,
  FileMusicIcon,
  FileVideoIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PencilIcon,
  PlusIcon,
  SendIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import Image from "next/image"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { cn } from "cn"

import { useMediaUpload } from "@/components/editor/panels/use-media-upload"
import { ChatMessageContent } from "@/components/editor/chat/chat-message"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  createChatConversationMutationFn,
  createChatRunMutationFn,
  confirmChatRunMutationFn,
  deleteChatConversationMutationFn,
  getChatMessagesQueryFn,
  listChatConversationsQueryFn,
  renameChatConversationMutationFn,
} from "@/lib/api"
import { useEditorStore } from "@/stores/editor-store"
import type { MediaKind } from "@/types/project"
import type { ChatConversation, ChatMessage, ChatRunEvent } from "@/types/chat"

interface ActionItem {
  type: string
  title: string
  description?: string
}

interface Message {
  id: string
  role: "user" | "assistant"
  content: string
  actions?: ActionItem[]
  attachments?: ChatAttachment[]
  timestamp: Date
}

interface ChatAttachment {
  id: string
  name: string
  kind: MediaKind
}

const QUICK_PROMPTS = [
  { label: "Cek isi video", prompt: "Coba cek apa yang ada di timeline ini." },
  { label: "Buat voiceover", prompt: "Buat voiceover untuk video ini dengan suara gadis." },
  { label: "Tambah SFX", prompt: "Tambahkan sound effect whoosh di awal video." },
  { label: "Ubah warna judul", prompt: "Ubah warna judul menjadi kuning." },
  { label: "Buat video ulang tahun", prompt: "Buat video ucapan ulang tahun 10 detik dengan background gradient, judul animasi, dan voiceover suara gadis." },
  { label: "Ubah durasi", prompt: "Ubah durasi video menjadi 15 detik." },
]

function chatProgressLabel(events: ChatRunEvent[]) {
  const latest = [...events].reverse().find((event) =>
    ["assistant_thinking", "tool_start", "tool_result", "confirmation_required", "confirmation_result"].includes(event.type)
  )
  if (!latest) return "Memahami instruksi…"
  if (latest.type === "confirmation_required") return "Menunggu persetujuanmu…"
  if (latest.type === "assistant_thinking") return "Menyusun adegan video…"
  if (latest.type === "tool_start" && latest.payload.name === "render_frames") return "Memeriksa tampilan video…"
  if (latest.type === "tool_result" && Array.isArray(latest.payload.previews)) return "Memeriksa hasil video…"
  if (latest.type === "tool_start") return "Membuat video sesuai instruksi…"
  return "Menyempurnakan video…"
}

export function ChatPanel() {
  const projectId = useEditorStore((state) => state.projectId)
  const { uploadFile } = useMediaUpload(projectId)

  const [conversations, setConversations] = useState<ChatConversation[]>([])
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content: "Ceritakan video yang ingin kamu buat. Saya akan membantu menyusun adegan, membuatnya, lalu memeriksa hasilnya.",
      timestamp: new Date(),
    },
  ])
  const [hasOlderMessages, setHasOlderMessages] = useState(false)
  const [olderMessagesCursor, setOlderMessagesCursor] = useState<number | null>(null)
  const [input, setInput] = useState("")
  const [attachments, setAttachments] = useState<ChatAttachment[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [isUploadingAttachments, setIsUploadingAttachments] = useState(false)
  const [runEvents, setRunEvents] = useState<ChatRunEvent[]>([])
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    runId: string
    confirmationId: string
    title: string
    summary: string
  } | null>(null)
  const [showQuickPrompts, setShowQuickPrompts] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const eventSourceRef = useRef<EventSource | null>(null)

  function toMessage(item: ChatMessage): Message {
    return {
      id: item.id,
      role: item.role,
      content: item.content,
      actions: item.metadata?.actions,
      attachments: item.metadata?.attachments,
      timestamp: new Date(item.createdAt),
    }
  }

  const loadMessages = useCallback(async (conversationId: string, before?: number) => {
    const data = await getChatMessagesQueryFn(projectId, conversationId, before)
    if (before === undefined) {
      setMessages(data.messages.map(toMessage))
    } else {
      setMessages((current) => [...data.messages.map(toMessage), ...current])
    }
    setHasOlderMessages(data.hasOlder)
    setOlderMessagesCursor(data.nextBefore)
    return data
  }, [projectId])

  const connectToRun = useCallback((conversationId: string, runId: string) => {
    const source = new EventSource(`/api/projects/${projectId}/conversations/${conversationId}/runs/${runId}/events`)
    eventSourceRef.current?.close()
    eventSourceRef.current = source

    const eventTypes = [
      "assistant_thinking",
      "tool_start",
      "tool_result",
      "local_result",
      "assistant_message",
      "run_error",
      "confirmation_required",
      "confirmation_result",
      "status",
    ]
    const onRunEvent = (event: Event) => {
      const messageEvent = event as MessageEvent<string>
      const type = event.type
      let payload: Record<string, unknown> = {}
      try {
        payload = JSON.parse(messageEvent.data) as Record<string, unknown>
      } catch {
        toast.error("Progres chat tidak valid.")
      }
      if (Array.isArray(payload.previews)) {
        payload.previews = payload.previews.map((preview) => {
          if (!preview || typeof preview !== "object" || typeof (preview as { id?: unknown }).id !== "string") return preview
          const item = preview as { id: string; label?: unknown }
          return {
            ...item,
            url: `/api/projects/${projectId}/conversations/${conversationId}/runs/${runId}/previews/${item.id}`,
          }
        })
      }
      setRunEvents((current) => [...current, { sequence: Number(messageEvent.lastEventId) || current.length + 1, type, payload }])
      if (type === "confirmation_required" && typeof payload.confirmationId === "string") {
        setPendingConfirmation({
          runId,
          confirmationId: payload.confirmationId,
          title: typeof payload.title === "string" ? payload.title : "Konfirmasi tindakan",
          summary: typeof payload.summary === "string" ? payload.summary : "AI meminta persetujuan untuk tindakan destruktif.",
        })
      }
      if (type === "confirmation_result") setPendingConfirmation(null)
      if (type === "status" && ["completed", "failed", "cancelled", "interrupted"].includes(String(payload.state))) {
        source.close()
        setPendingConfirmation(null)
        setIsGenerating(false)
        void loadMessages(conversationId)
      }
    }
    for (const type of eventTypes) source.addEventListener(type, onRunEvent)
    return source
  }, [loadMessages, projectId])

  const executeChatRun = useCallback(async (conversationId: string, runId: string) => {
    const response = await fetch("/api/agent/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, conversationId, runId }),
    })
    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}))
      throw new Error(errJson.error || `Error ${response.status}`)
    }
    return response.json()
  }, [projectId])

  useEffect(() => {
    let cancelled = false
    async function loadProjectChat() {
      try {
        localStorage.removeItem("motion_claude_api_key")
        localStorage.removeItem("motion_ai_provider")
        const found = await listChatConversationsQueryFn(projectId)
        const available = found.length ? found : [await createChatConversationMutationFn(projectId)]
        if (cancelled) return
        setConversations(available)
        setActiveConversationId(available[0].id)
        const selected = available[0]
        const data = await getChatMessagesQueryFn(projectId, selected.id)
        if (!cancelled) {
          setMessages(data.messages.map(toMessage))
          setHasOlderMessages(data.hasOlder)
          setOlderMessagesCursor(data.nextBefore)
          if (data.latestRun) {
            setIsGenerating(true)
            setRunEvents([])
            connectToRun(selected.id, data.latestRun.id)
            if (data.latestRun.state === "queued") {
              void executeChatRun(selected.id, data.latestRun.id).catch((error: unknown) => {
                if (!cancelled) {
                  toast.error("Chat sebelumnya terhenti", { description: error instanceof Error ? error.message : undefined })
                  setIsGenerating(false)
                }
              })
            }
          }
        }
      } catch (error) {
        if (!cancelled) {
          toast.error("Gagal memuat riwayat chat", {
            description: error instanceof Error ? error.message : "Periksa koneksi lalu coba lagi.",
          })
        }
      }
    }
    void loadProjectChat()
    return () => {
      cancelled = true
      eventSourceRef.current?.close()
    }
  }, [connectToRun, executeChatRun, loadMessages, projectId])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, isGenerating])

  async function handleSend(textToSend?: string) {
    const query = (textToSend || input).trim()
    if (!query || isGenerating || isUploadingAttachments || !activeConversationId) return
    const messageAttachments = [...attachments]
    setInput("")
    setAttachments([])
    setIsGenerating(true)
    setRunEvents([])
    setPendingConfirmation(null)

    try {
      const requestId = crypto.randomUUID()
      const { run, message } = await createChatRunMutationFn({
        projectId,
        conversationId: activeConversationId,
        message: query,
        requestId,
        provider: "anthropic",
        attachments: messageAttachments.map(({ id }) => ({ id })),
      })
      setMessages((prev) => [...prev.filter((item) => item.id !== message.id), toMessage(message)])

      connectToRun(activeConversationId, run.id)
      await executeChatRun(activeConversationId, run.id)
      await loadMessages(activeConversationId)
      const updatedConversations = await listChatConversationsQueryFn(projectId)
      setConversations(updatedConversations)
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      const message = ["sedang diproses", "tidak valid", "tidak ditemukan"].some((hint) => errorMessage.includes(hint))
        ? errorMessage
        : "AI sedang tidak tersedia. Coba lagi nanti."
      toast.error("Belum bisa membuat video", { description: message })
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: message,
          timestamp: new Date(),
        },
      ])
    } finally {
      setIsGenerating(false)
    }
  }

  async function handleConfirmation(approved: boolean) {
    if (!activeConversationId || !pendingConfirmation) return
    try {
      await confirmChatRunMutationFn({
        projectId,
        conversationId: activeConversationId,
        runId: pendingConfirmation.runId,
        confirmationId: pendingConfirmation.confirmationId,
        approved,
      })
      setPendingConfirmation(null)
    } catch (error) {
      toast.error("Konfirmasi tidak dapat diproses", { description: error instanceof Error ? error.message : undefined })
    }
  }

  async function handleCreateConversation() {
    try {
      const conversation = await createChatConversationMutationFn(projectId)
      setConversations((current) => [conversation, ...current])
      setActiveConversationId(conversation.id)
      setMessages([])
      setHasOlderMessages(false)
      setOlderMessagesCursor(null)
      setRunEvents([])
    } catch (error) {
      toast.error("Percakapan belum bisa dibuat", { description: error instanceof Error ? error.message : undefined })
    }
  }

  async function handleSelectConversation(conversationId: string) {
    if (isGenerating) return
    setActiveConversationId(conversationId)
    setRunEvents([])
    try {
      const data = await loadMessages(conversationId)
      if (data.latestRun) {
        setIsGenerating(true)
        connectToRun(conversationId, data.latestRun.id)
        if (data.latestRun.state === "queued") {
          void executeChatRun(conversationId, data.latestRun.id).catch((error: unknown) => {
            toast.error("Chat sebelumnya terhenti", { description: error instanceof Error ? error.message : undefined })
            setIsGenerating(false)
          })
        }
      } else {
        setIsGenerating(false)
      }
    } catch (error) {
      toast.error("Percakapan belum bisa dimuat", { description: error instanceof Error ? error.message : undefined })
    }
  }

  async function handleRenameConversation() {
    const active = conversations.find((item) => item.id === activeConversationId)
    if (!active || isGenerating) return
    const title = window.prompt("Nama percakapan", active.title)?.trim()
    if (!title || title === active.title) return
    try {
      const renamed = await renameChatConversationMutationFn(projectId, active.id, title)
      setConversations((current) => current.map((item) => item.id === renamed.id ? { ...item, title: renamed.title } : item))
    } catch (error) {
      toast.error("Gagal mengganti nama percakapan", { description: error instanceof Error ? error.message : undefined })
    }
  }

  async function handleDeleteConversation() {
    const active = conversations.find((item) => item.id === activeConversationId)
    if (!active || isGenerating || !window.confirm(`Hapus percakapan "${active.title}" beserta riwayatnya?`)) return
    try {
      const { cleanupWarning } = await deleteChatConversationMutationFn(projectId, active.id)
      if (cleanupWarning) toast.warning("Percakapan dihapus, tetapi sebagian pratinjau lokal belum terhapus.")
      const remaining = await listChatConversationsQueryFn(projectId)
      const available = remaining.length ? remaining : [await createChatConversationMutationFn(projectId)]
      setConversations(available)
      setActiveConversationId(available[0].id)
      await loadMessages(available[0].id)
    } catch (error) {
      toast.error("Gagal menghapus percakapan", { description: error instanceof Error ? error.message : undefined })
    }
  }

  async function handleFilesSelected(files: FileList | null) {
    if (!files?.length) return
    const selectedFiles = Array.from(files)
    if (attachments.length + selectedFiles.length > 20) {
      toast.error("Maksimal 20 file referensi per pesan.")
      if (fileInputRef.current) fileInputRef.current.value = ""
      return
    }
    setIsUploadingAttachments(true)
    try {
      const uploaded = await Promise.all(selectedFiles.map(uploadFile))
      const successful = uploaded.filter((media) => media !== null)
      if (successful.length) {
        setAttachments((current) => [
          ...current,
          ...successful.map(({ id, name, kind }) => ({ id, name, kind })),
        ])
      }
    } catch (error) {
      toast.error("Gagal mengunggah referensi", {
        description: error instanceof Error ? error.message : "Periksa koneksi lalu coba lagi.",
      })
    } finally {
      setIsUploadingAttachments(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const visibleRunEvents = runEvents.filter((event) =>
    ["tool_start", "tool_result", "local_result", "run_error"].includes(event.type)
  )

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/20 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs font-semibold">AI Video</span>
          <select
            aria-label="Pilih percakapan"
            value={activeConversationId ?? ""}
            onChange={(event) => void handleSelectConversation(event.target.value)}
            disabled={isGenerating}
            className="h-7 min-w-0 max-w-40 rounded-md border border-border bg-background px-1.5 text-[11px] font-medium"
          >
            {conversations.map((conversation) => (
              <option key={conversation.id} value={conversation.id}>{conversation.title}</option>
            ))}
          </select>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              type="button"
              aria-label="Percakapan baru"
              disabled={isGenerating}
              onClick={() => void handleCreateConversation()}
              className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              <PlusIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent>Percakapan baru</TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger
              type="button"
              aria-label="Opsi percakapan"
              disabled={!activeConversationId || isGenerating}
              className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              <MoreHorizontalIcon className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem onClick={() => void handleRenameConversation()}>
                <PencilIcon />
                Ganti nama
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => void handleDeleteConversation()}>
                <Trash2Icon />
                Hapus percakapan
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3.5 text-[13px]">
            {hasOlderMessages && olderMessagesCursor !== null && activeConversationId && (
              <button
                type="button"
                onClick={() => void loadMessages(activeConversationId, olderMessagesCursor)}
                className="mx-auto block rounded-lg px-3 py-1.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Muat pesan sebelumnya
              </button>
            )}
            {messages.length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                Ceritakan video yang ingin dibuat, misalnya: “Buat video ulang tahun 10 detik dengan voiceover.”
              </p>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                className={cn("flex flex-col gap-1", m.role === "user" ? "items-end" : "items-start")}
              >
                <div
                  className={cn(
                    "max-w-[96%] rounded-2xl px-3.5 py-2.5",
                    m.role === "user"
                      ? "bg-primary text-primary-foreground font-medium rounded-br-sm"
                      : "bg-muted/70 text-foreground border border-border/50 rounded-bl-sm"
                  )}
                >
                  {m.attachments?.length ? (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {m.attachments.map((file) => (
                        <span key={file.id} className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-background/25 px-2 py-1 text-[11px]">
                          {file.kind === "image" ? <FileImageIcon className="size-3.5 shrink-0" /> : file.kind === "video" ? <FileVideoIcon className="size-3.5 shrink-0" /> : <FileMusicIcon className="size-3.5 shrink-0" />}
                          <span className="truncate">{file.name}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <ChatMessageContent content={m.content} cleanIcons={m.role === "assistant"} />

                  {/* Render Action Badges if any */}
                  {m.actions && m.actions.length > 0 && (
                    <details className="mt-2.5 border-t border-border/40 pt-2">
                      <summary className="cursor-pointer text-[11px] font-medium text-muted-foreground">
                        Rincian pengerjaan
                      </summary>
                      <div className="mt-2 flex flex-col gap-1.5">
                        {m.actions.map((act, idx) => (
                          <div
                            key={`${act.type}-${idx}`}
                            className="rounded-lg border border-border/40 bg-background/50 px-2.5 py-2 text-[11px]"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-foreground">{act.title}</p>
                              {act.description && (
                                <p className="mt-0.5 text-[10px] text-muted-foreground">{act.description}</p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
                <span className="text-[10px] text-muted-foreground px-1">
                  {m.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            ))}

            {visibleRunEvents.length > 0 && (
              <details className="ml-1 rounded-lg border border-border/50 bg-muted/30 px-2.5 py-2 text-[11px]">
                <summary className="cursor-pointer font-medium text-muted-foreground">
                  Lihat proses pembuatan ({visibleRunEvents.length})
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  {visibleRunEvents.map((event) => (
                    <div
                      key={`${event.sequence}-${event.type}`}
                      className={cn(
                        "rounded-md border px-2.5 py-2",
                        event.type === "run_error" ? "border-destructive/40 bg-destructive/5" : "border-border/50 bg-background/50"
                      )}
                    >
                      <p className="font-medium">
                        {event.type === "run_error" ? "Proses gagal" : typeof event.payload.title === "string" ? event.payload.title : "Proses video"}
                        {event.type === "tool_start" ? " · berjalan" : ""}
                        {event.payload.isError === true ? " · gagal" : ""}
                      </p>
                      {(typeof event.payload.summary === "string" || typeof event.payload.message === "string") && (
                        <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
                          {typeof event.payload.summary === "string" ? event.payload.summary : event.payload.message as string}
                        </p>
                      )}
                      {Array.isArray(event.payload.previews) && (
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          {event.payload.previews.map((preview, index) => {
                            if (!preview || typeof preview !== "object" || typeof (preview as { url?: unknown }).url !== "string") return null
                            const item = preview as { url: string; label?: unknown }
                            return (
                              <figure key={`${event.sequence}-preview-${index}`} className="relative min-w-0 aspect-video">
                                <Image
                                  src={item.url}
                                  alt={typeof item.label === "string" ? item.label : "Pratinjau frame video"}
                                  loading="lazy"
                                  fill
                                  unoptimized
                                  sizes="(max-width: 640px) 50vw, 320px"
                                  className="rounded-md border border-border/60 object-contain bg-black/80"
                                />
                                {typeof item.label === "string" && (
                                  <figcaption className="mt-1 line-clamp-2 text-[10px] text-muted-foreground">{item.label}</figcaption>
                                )}
                              </figure>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}

            {pendingConfirmation && (
              <div className="ml-1 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-xs">
                <p className="font-semibold">{pendingConfirmation.title} — perlu persetujuan</p>
                <p className="mt-1 text-muted-foreground">{pendingConfirmation.summary}</p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConfirmation(false)}
                    className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-muted"
                  >
                    Tolak
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmation(true)}
                    className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
                  >
                    Setujui tindakan
                  </button>
                </div>
              </div>
            )}

            {isGenerating && (
              <div className="flex w-fit items-center gap-2 rounded-2xl border border-border/40 bg-muted/40 p-3 text-xs text-muted-foreground">
                <span className="size-2 rounded-full bg-primary animate-ping" />
                <span className="font-medium">{chatProgressLabel(runEvents)}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
      </div>

      <div className="shrink-0 border-t border-border bg-card p-3">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                handleSend()
              }}
              className="rounded-2xl border border-border bg-muted/50 p-2 focus-within:border-primary/80 focus-within:ring-2 focus-within:ring-primary/20"
            >
              {attachments.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5 px-1 pt-0.5">
                  {attachments.map((file) => (
                    <span key={file.id} className="flex max-w-full items-center gap-1.5 rounded-lg border border-border/70 bg-background/80 px-2 py-1 text-[11px]">
                      {file.kind === "image" ? <FileImageIcon className="size-3.5 shrink-0 text-muted-foreground" /> : file.kind === "video" ? <FileVideoIcon className="size-3.5 shrink-0 text-muted-foreground" /> : <FileMusicIcon className="size-3.5 shrink-0 text-muted-foreground" />}
                      <span className="max-w-40 truncate">{file.name}</span>
                      <button
                        type="button"
                        aria-label={`Hapus ${file.name} dari lampiran`}
                        onClick={() => setAttachments((current) => current.filter((item) => item.id !== file.id))}
                        className="grid size-4 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {isUploadingAttachments && (
                <p className="px-1 pb-1 text-[11px] text-muted-foreground">Mengunggah referensi ke Media proyek…</p>
              )}
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    handleSend()
                  }
                }}
                placeholder="Ceritakan video yang ingin dibuat…"
                className="max-h-28 min-h-9 w-full resize-none bg-transparent px-1.5 py-1.5 text-[13px] outline-none placeholder:text-muted-foreground"
              />
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*,audio/*"
                    multiple
                    hidden
                    onChange={(event) => void handleFilesSelected(event.currentTarget.files)}
                  />
                  <Tooltip>
                    <TooltipTrigger
                      type="button"
                      aria-label="Lampirkan file referensi"
                      disabled={isUploadingAttachments || isGenerating}
                      onClick={() => fileInputRef.current?.click()}
                      className="grid size-8 place-items-center rounded-xl text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
                    >
                      <PaperclipIcon className="size-4" />
                    </TooltipTrigger>
                    <TooltipContent>Lampirkan gambar, video, atau audio</TooltipContent>
                  </Tooltip>
                  <Popover open={showQuickPrompts} onOpenChange={setShowQuickPrompts}>
                    <PopoverTrigger
                      type="button"
                      aria-label="Buka saran instruksi"
                      className="grid size-8 place-items-center rounded-xl text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      <SparklesIcon className="size-4" />
                    </PopoverTrigger>
                    <PopoverContent align="start" side="top" className="w-72 gap-2 rounded-2xl p-3">
                      <div className="flex flex-col gap-0.5">
                        <PopoverTitle className="text-xs font-semibold">Saran instruksi</PopoverTitle>
                        <PopoverDescription className="text-[11px]">Pilih untuk memasukkannya ke kolom chat.</PopoverDescription>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {QUICK_PROMPTS.map((item) => (
                          <button
                            key={item.label}
                            type="button"
                            onClick={() => {
                              setInput(item.prompt)
                              setShowQuickPrompts(false)
                              requestAnimationFrame(() => textareaRef.current?.focus())
                            }}
                            className="min-h-9 rounded-lg border border-border/70 bg-background px-2 py-1.5 text-left text-[11px] leading-snug transition-colors hover:border-primary/50 hover:bg-muted"
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
                <button
                  type="submit"
                  aria-label="Kirim instruksi"
                  disabled={!input.trim() || isGenerating || isUploadingAttachments || !activeConversationId}
                  className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <SendIcon className="size-3.5" />
                </button>
              </div>
            </form>
      </div>
    </div>
  )
}
