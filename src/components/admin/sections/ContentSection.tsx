"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  Layers, Film, ListVideo, LayoutTemplate, CalendarClock, RadioTower, Siren,
  Plus, Trash2, Upload, Loader2, Play, Pause, RotateCw, ChevronUp, ChevronDown, Eye, KeyRound, CheckCircle2,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { getJSON, postJSON, putJSON, patchJSON, deleteJSON, uploadAsset } from "../api"

/**
 * CONTENIDO MULTIPANTALLA — canales, biblioteca, playlists, layouts,
 * programación, fuentes de vídeo y emergencia en un solo lugar.
 */
type Tab = "channels" | "media" | "playlists" | "layouts" | "schedule" | "streams" | "emergency"

const TABS: { id: Tab; label: string; icon: typeof Layers }[] = [
  { id: "channels", label: "Canales", icon: Layers },
  { id: "media", label: "Biblioteca", icon: Film },
  { id: "playlists", label: "Playlists", icon: ListVideo },
  { id: "layouts", label: "Layouts", icon: LayoutTemplate },
  { id: "schedule", label: "Programación", icon: CalendarClock },
  { id: "streams", label: "Fuentes de vídeo", icon: RadioTower },
  { id: "emergency", label: "Emergencia", icon: Siren },
]

interface Channel {
  id: string; slug: string; name: string; description: string | null; active: boolean
  themeId: string | null; layoutId: string | null; playlistId: string | null; streamSourceId: string | null
  volume: number; muted: boolean; tickerEnabled: boolean; overrides: Record<string, unknown>
  _count?: { screens: number }
}
interface Media {
  id: string; name: string; kind: string; mimeType: string; sizeBytes: number; url: string
  thumbnailUrl: string | null; favorite: boolean; status: string; folder: string | null; tags: string[]; uses: number
  width: number | null; height: number | null
}
interface Playlist {
  id: string; name: string; active: boolean; loopMode: string; shuffle: boolean; version: number
  itemCount?: number; uses?: number
}
interface PlaylistItem {
  id: string; kind: string; mediaAssetId: string | null; widgetType: string | null; durationMs: number
  orderIndex: number; config: Record<string, unknown>; mediaAsset?: { name: string; url: string } | null
  streamSourceId: string | null
}
interface Layout {
  id: string; name: string; aspectRatio: string; status: string; version: number
  _count?: { zones: number }; zones?: { id: string; name: string; widgetType: string; x: number; y: number; width: number; height: number; zIndex: number }[]
}
interface Rule {
  id: string; name: string; enabled: boolean; targetType: string; screenId: string | null
  groupId: string | null; channelId: string | null; weekdays: string; startTime: string | null
  endTime: string | null; priority: number; kind: string; playlistId: string | null; layoutId: string | null
  themeId: string | null; timezone: string; playlist?: { name: string } | null; channel?: { name: string } | null
  group?: { name: string } | null; screen?: { name: string; code: string } | null
}
interface StreamSource {
  id: string; name: string; type: string; active: boolean; app: string; keyPrefix: string | null; hasKey: boolean
  hlsUrl: string | null; fallbackType: string; fallbackMessage: string | null; uses: number; lastPublishedAt: string | null
}
interface Emergency {
  id: string; scopeType: string; scopeId: string | null; message: string; priority: number; expiresAt: string
}
interface ScreenOpt { id: string; code: string; name: string }
interface GroupOpt { id: string; name: string }
interface ThemeOpt { id: string; name: string; isDefault?: boolean }

const selectCls =
  "h-9 w-full rounded-md border border-white/12 bg-white/[0.04] px-2 text-sm text-white/85 focus:outline-none focus:ring-1 focus:ring-amber-400/60"
const rowCls = "flex items-center gap-3 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2"

export default function ContentSection({ user }: { user: { name: string; role: string } }) {
  const [tab, setTab] = useState<Tab>("channels")
  const canEdit = user.role === "ADMIN" || user.role === "OPERATOR"

  return (
    <div className="p-5 space-y-4 max-w-6xl">
      <div>
        <h1 className="text-xl font-bold text-white">Contenido y pantallas</h1>
        <p className="text-sm text-white/45">
          Canales reutilizables, biblioteca local, playlists, layouts por zonas, programación y fuentes de vídeo independientes.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                active ? "bg-amber-500/15 text-amber-300" : "text-white/55 hover:text-white hover:bg-white/5"
              }`}
            >
              <Icon size={15} /> {t.label}
            </button>
          )
        })}
      </div>

      {tab === "channels" && <ChannelsTab canEdit={canEdit} />}
      {tab === "media" && <MediaTab canEdit={canEdit} />}
      {tab === "playlists" && <PlaylistsTab canEdit={canEdit} />}
      {tab === "layouts" && <LayoutsTab canEdit={canEdit} />}
      {tab === "schedule" && <ScheduleTab canEdit={canEdit} />}
      {tab === "streams" && <StreamsTab canEdit={canEdit} />}
      {tab === "emergency" && <EmergencyTab canEdit={canEdit} />}
    </div>
  )
}

function useList<T>(path: string) {
  const [items, setItems] = useState<T[] | null>(null)
  const load = useCallback(() => {
    getJSON<{ items: T[] }>(path)
      .then((d) => setItems(d.items))
      .catch(() => setItems([]))
  }, [path])
  useEffect(() => {
    load()
  }, [load])
  return { items, load }
}

function useItems<T>(path: string): T[] | null {
  const { items } = useList<T>(path)
  return items
}

function SectionCard({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="border-white/8 bg-white/[0.02]">
      <CardHeader className="pb-3 flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm font-semibold text-white/80">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className="space-y-2">{children}</CardContent>
    </Card>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-white/35 py-4 text-center">{text}</p>
}

// ---------------------------------------------------------------------------
// Canales
// ---------------------------------------------------------------------------

function ChannelsTab({ canEdit }: { canEdit: boolean }) {
  const { items, load } = useList<Channel>("/api/admin/channels")
  const playlists = useItems<Playlist>("/api/admin/playlists")
  const layouts = useItems<Layout>("/api/admin/layouts")
  const sources = useItems<StreamSource>("/api/admin/stream-sources")
  const [themes, setThemes] = useState<ThemeOpt[]>([])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Channel | null>(null)
  const [form, setForm] = useState({ name: "", slug: "", themeId: "", layoutId: "", playlistId: "", streamSourceId: "", volume: 80, muted: true, tickerEnabled: true })
  const [busy, setBusy] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    getJSON<{ themes: ThemeOpt[] }>("/api/admin/themes")
      .then((d) => setThemes(d.themes ?? []))
      .catch(() => setThemes([]))
  }, [])

  const start = (c?: Channel) => {
    setEditing(c ?? null)
    setForm({
      name: c?.name ?? "",
      slug: c?.slug ?? "",
      themeId: c?.themeId ?? "",
      layoutId: c?.layoutId ?? "",
      playlistId: c?.playlistId ?? "",
      streamSourceId: c?.streamSourceId ?? "",
      volume: c?.volume ?? 80,
      muted: c?.muted ?? true,
      tickerEnabled: c?.tickerEnabled ?? true,
    })
    setOpen(true)
  }

  const submit = async () => {
    if (!form.name.trim()) return toast({ title: "Nombre requerido", variant: "destructive" })
    const slug = form.slug.trim() || form.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    const payload = {
      name: form.name.trim(),
      slug,
      themeId: form.themeId || null,
      layoutId: form.layoutId || null,
      playlistId: form.playlistId || null,
      streamSourceId: form.streamSourceId || null,
      volume: Number(form.volume),
      muted: form.muted,
      tickerEnabled: form.tickerEnabled,
    }
    setBusy(true)
    try {
      if (editing) await putJSON(`/api/admin/channels/${editing.id}`, payload)
      else await postJSON("/api/admin/channels", payload)
      setOpen(false)
      load()
      toast({ title: editing ? "Canal actualizado" : "Canal creado" })
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  const remove = async (c: Channel) => {
    if (!confirm(`¿Eliminar el canal «${c.name}»? Las pantallas asignadas quedarán sin canal.`)) return
    try {
      await deleteJSON(`/api/admin/channels/${c.id}?force=1`)
      load()
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    }
  }

  return (
    <div className="space-y-3">
      <SectionCard
        title="Canales reutilizables"
        action={
          canEdit && (
            <Button size="sm" onClick={() => start()} className="bg-amber-500 text-black hover:bg-amber-400">
              <Plus size={14} /> Nuevo canal
            </Button>
          )
        }
      >
        {items === null ? (
          <Loader2 className="animate-spin mx-auto" size={18} />
        ) : items.length === 0 ? (
          <Empty text="Sin canales todavía" />
        ) : (
          items.map((c) => (
            <div key={c.id} className={rowCls}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white/90">{c.name}</span>
                  <Badge variant="outline" className="text-[10px] text-white/50 border-white/15">
                    {c.slug}
                  </Badge>
                  {!c.active && <Badge className="text-[10px] bg-red-500/15 text-red-300">inactivo</Badge>}
                </div>
                <div className="text-xs text-white/40 truncate">
                  {c._count?.screens ?? 0} pantalla(s) · tema {c.themeId ?? "global"} · volumen {c.volume}
                  {c.muted ? " · silenciado" : ""}
                </div>
              </div>
              {canEdit && (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => start(c)}>
                    Editar
                  </Button>
                  {c.slug !== "default" && (
                    <Button size="sm" variant="ghost" className="text-red-300" onClick={() => remove(c)}>
                      <Trash2 size={14} />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </SectionCard>

      {open && (
        <SectionCard title={editing ? `Editar «${editing.name}»` : "Nuevo canal"}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Nombre">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Slug (minúsculas y guiones)">
              <Input value={form.slug} placeholder="auto" onChange={(e) => setForm({ ...form, slug: e.target.value })} />
            </Field>
            <Field label="Tema">
              <select className={selectCls} value={form.themeId} onChange={(e) => setForm({ ...form, themeId: e.target.value })}>
                <option value="">Heredar tema global</option>
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Layout">
              <select className={selectCls} value={form.layoutId} onChange={(e) => setForm({ ...form, layoutId: e.target.value })}>
                <option value="">Sin layout (pantalla clásica)</option>
                {(layouts ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.status})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Playlist">
              <select className={selectCls} value={form.playlistId} onChange={(e) => setForm({ ...form, playlistId: e.target.value })}>
                <option value="">Sin playlist</option>
                {(playlists ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fuente de vídeo">
              <select className={selectCls} value={form.streamSourceId} onChange={(e) => setForm({ ...form, streamSourceId: e.target.value })}>
                <option value="">Fuente global</option>
                {(sources ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.type})
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Volumen (${form.volume}%)`}>
              <input
                type="range"
                min={0}
                max={100}
                value={form.volume}
                onChange={(e) => setForm({ ...form, volume: Number(e.target.value) })}
                className="w-full accent-amber-400"
              />
            </Field>
            <div className="flex items-center gap-4 pt-5">
              <label className="flex items-center gap-2 text-sm text-white/70">
                <input type="checkbox" checked={form.muted} onChange={(e) => setForm({ ...form, muted: e.target.checked })} /> Silenciado
              </label>
              <label className="flex items-center gap-2 text-sm text-white/70">
                <input type="checkbox" checked={form.tickerEnabled} onChange={(e) => setForm({ ...form, tickerEnabled: e.target.checked })} /> Ticker
              </label>
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <Button onClick={submit} disabled={busy} className="bg-amber-500 text-black hover:bg-amber-400">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Guardar
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
          </div>
        </SectionCard>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-white/50">{label}</Label>
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Biblioteca
// ---------------------------------------------------------------------------

function MediaTab({ canEdit }: { canEdit: boolean }) {
  const [items, setItems] = useState<Media[] | null>(null)
  const [q, setQ] = useState("")
  const [kind, setKind] = useState("")
  const [busy, setBusy] = useState(false)
  const [integrity, setIntegrity] = useState<{ missing: unknown[]; orphans: string[]; missingThumbs: unknown[] } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { toast } = useToast()

  const load = useCallback(() => {
    const params = new URLSearchParams()
    if (q) params.set("q", q)
    if (kind) params.set("kind", kind)
    getJSON<{ items: Media[] }>(`/api/admin/media?${params.toString()}`)
      .then((d) => setItems(d.items))
      .catch(() => setItems([]))
  }, [q, kind])
  useEffect(() => {
    load()
  }, [load])

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setBusy(true)
    try {
      for (const f of Array.from(files)) {
        const r = await uploadAsset(f)
        if (r.deduplicated) toast({ title: "Duplicado", description: `${f.name} ya existía (mismo checksum)` })
      }
      load()
    } catch (e) {
      toast({ title: "Error subiendo", description: (e as Error).message, variant: "destructive" })
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ""
    }
  }

  const toggleFav = async (m: Media) => {
    await patchJSON(`/api/admin/media/${m.id}`, { favorite: !m.favorite }).catch(() => {})
    load()
  }
  const remove = async (m: Media) => {
    if (!confirm(`¿Eliminar «${m.name}»?`)) return
    try {
      await deleteJSON(`/api/admin/media/${m.id}`)
      load()
    } catch (e) {
      toast({ title: "No se puede eliminar", description: (e as Error).message, variant: "destructive" })
    }
  }
  const checkIntegrity = async () => {
    try {
      const d = await getJSON<{ missing: unknown[]; orphans: string[]; missingThumbs: unknown[] }>("/api/admin/media/integrity")
      setIntegrity(d)
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    }
  }

  return (
    <SectionCard
      title={`Biblioteca (${items?.length ?? 0})`}
      action={
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={checkIntegrity}>
            Verificar integridad
          </Button>
          {canEdit && (
            <>
              <input ref={inputRef} type="file" multiple accept="image/*,video/*" className="hidden" onChange={(e) => upload(e.target.files)} />
              <Button size="sm" onClick={() => inputRef.current?.click()} disabled={busy} className="bg-amber-500 text-black hover:bg-amber-400">
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Subir
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="flex gap-2 pb-2">
        <Input placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <select className={selectCls + " max-w-[160px]"} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Todo</option>
          <option value="image">Imágenes</option>
          <option value="video">Vídeos</option>
          <option value="document">Documentos</option>
        </select>
      </div>

      {integrity && (
        <div className="rounded-lg border border-white/10 bg-black/20 p-3 text-xs text-white/60 space-y-1">
          <div>Faltan en disco: {integrity.missing.length} · Miniaturas ausentes: {integrity.missingThumbs.length} · Huérfanos: {integrity.orphans.length}</div>
          {integrity.orphans.slice(0, 5).map((o) => (
            <div key={o} className="text-white/40">
              {o}
            </div>
          ))}
        </div>
      )}

      {items === null ? (
        <Loader2 className="animate-spin mx-auto" size={18} />
      ) : items.length === 0 ? (
        <Empty text="Sin medios. Sube imágenes o vídeos." />
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {items.map((m) => (
            <div key={m.id} className="rounded-lg border border-white/8 bg-white/[0.02] overflow-hidden">
              <div className="aspect-video bg-black/40 flex items-center justify-center overflow-hidden">
                {m.kind === "image" ? (
                  <img src={m.thumbnailUrl ?? m.url} alt={m.name} className="w-full h-full object-cover" />
                ) : (
                  <Film size={26} className="text-white/25" />
                )}
              </div>
              <div className="p-2 space-y-1">
                <div className="text-xs font-medium text-white/80 truncate" title={m.name}>
                  {m.name}
                </div>
                <div className="text-[10px] text-white/40">
                  {m.kind} · {Math.round(m.sizeBytes / 1024)} KB {m.width ? `· ${m.width}×${m.height}` : ""} · {m.uses} uso(s)
                </div>
                <div className="flex gap-1 pt-1">
                  <Button size="sm" variant="ghost" className="h-6 px-2" onClick={() => toggleFav(m)}>
                    {m.favorite ? "★" : "☆"}
                  </Button>
                  {canEdit && (
                    <Button size="sm" variant="ghost" className="h-6 px-2 text-red-300" onClick={() => remove(m)}>
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------

function PlaylistsTab({ canEdit }: { canEdit: boolean }) {
  const { items, load } = useList<Playlist>("/api/admin/playlists")
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<{ items: PlaylistItem[] } | null>(null)
  const media = useItems<Media>("/api/admin/media?limit=100")
  const [newName, setNewName] = useState("")
  const [addKind, setAddKind] = useState("media")
  const [addMedia, setAddMedia] = useState("")
  const [addWidget, setAddWidget] = useState("clock")
  const [addDuration, setAddDuration] = useState(10)
  const { toast } = useToast()

  const loadDetail = useCallback((id: string) => {
    getJSON<{ item: { items: PlaylistItem[] } }>(`/api/admin/playlists/${id}`)
      .then((d) => setDetail({ items: d.item.items }))
      .catch(() => setDetail({ items: [] }))
  }, [])
  useEffect(() => {
    if (selected) loadDetail(selected)
  }, [selected, loadDetail])

  const create = async () => {
    if (!newName.trim()) return
    await postJSON("/api/admin/playlists", { name: newName.trim() }).catch((e) =>
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    )
    setNewName("")
    load()
  }

  const addItem = async () => {
    if (!selected) return
    const body: Record<string, unknown> = {
      kind: addKind,
      durationMs: Math.max(1, addDuration) * 1000,
      fit: "cover",
      transition: "fade",
    }
    if (addKind === "media") {
      if (!addMedia) return toast({ title: "Elige un medio", variant: "destructive" })
      body.mediaAssetId = addMedia
    } else if (addKind === "widget") body.widgetType = addWidget
    try {
      await postJSON(`/api/admin/playlists/${selected}/items`, body)
      loadDetail(selected)
      load()
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    }
  }

  const move = async (index: number, dir: -1 | 1) => {
    if (!selected || !detail) return
    const next = [...detail.items]
    const j = index + dir
    if (j < 0 || j >= next.length) return
    ;[next[index], next[j]] = [next[j], next[index]]
    await putJSON(`/api/admin/playlists/${selected}/items`, { order: next.map((i) => i.id) }).catch(() => {})
    loadDetail(selected)
  }

  const removeItem = async (id: string) => {
    if (!selected) return
    await deleteJSON(`/api/admin/playlists/${selected}/items/${id}`).catch(() => {})
    loadDetail(selected)
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <SectionCard
        title="Playlists"
        action={
          canEdit && (
            <div className="flex gap-2">
              <Input placeholder="Nombre" value={newName} onChange={(e) => setNewName(e.target.value)} className="h-8 w-36" />
              <Button size="sm" onClick={create} className="bg-amber-500 text-black hover:bg-amber-400">
                <Plus size={14} />
              </Button>
            </div>
          )
        }
      >
        {(items ?? []).length === 0 && <Empty text="Sin playlists" />}
        {(items ?? []).map((p) => (
          <button
            key={p.id}
            onClick={() => setSelected(p.id)}
            className={`${rowCls} w-full text-left ${selected === p.id ? "border-amber-500/40 bg-amber-500/5" : ""}`}
          >
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-white/90">{p.name}</div>
              <div className="text-[11px] text-white/40">
                {p.itemCount ?? 0} elementos · v{p.version} · {p.loopMode} {p.shuffle ? "· aleatorio" : ""}
              </div>
            </div>
            {canEdit && (
              <span
                role="button"
                tabIndex={0}
                onClick={async (e) => {
                  e.stopPropagation()
                  if (!confirm(`¿Eliminar «${p.name}»?`)) return
                  await deleteJSON(`/api/admin/playlists/${p.id}?force=1`).catch(() => {})
                  if (selected === p.id) setSelected(null)
                  load()
                }}
                className="text-red-300/80 p-1"
              >
                <Trash2 size={14} />
              </span>
            )}
          </button>
        ))}
      </SectionCard>

      <SectionCard title={selected ? "Elementos de la playlist" : "Selecciona una playlist"}>
        {!selected ? (
          <Empty text="Elige una playlist a la izquierda" />
        ) : (
          <>
            {canEdit && (
              <div className="flex flex-wrap gap-2 pb-2">
                <select className={selectCls + " max-w-[120px]"} value={addKind} onChange={(e) => setAddKind(e.target.value)}>
                  <option value="media">Medio</option>
                  <option value="widget">Widget</option>
                  <option value="message">Mensaje</option>
                  <option value="stream">Stream</option>
                </select>
                {addKind === "media" && (
                  <select className={selectCls + " max-w-[200px]"} value={addMedia} onChange={(e) => setAddMedia(e.target.value)}>
                    <option value="">Medio…</option>
                    {(media ?? []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
                {addKind === "widget" && (
                  <select className={selectCls + " max-w-[150px]"} value={addWidget} onChange={(e) => setAddWidget(e.target.value)}>
                    {["clock", "ticker", "promotions", "dish", "menu", "text", "socials", "logo", "schedule"].map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                )}
                <Input
                  type="number"
                  min={1}
                  value={addDuration}
                  onChange={(e) => setAddDuration(Number(e.target.value))}
                  className="h-9 w-20"
                  title="Duración (s)"
                />
                <Button size="sm" onClick={addItem} className="bg-amber-500 text-black hover:bg-amber-400">
                  <Plus size={14} /> Añadir
                </Button>
              </div>
            )}
            {detail === null ? (
              <Loader2 className="animate-spin mx-auto" size={18} />
            ) : detail.items.length === 0 ? (
              <Empty text="Playlist vacía" />
            ) : (
              detail.items.map((it, index) => (
                <div key={it.id} className={rowCls}>
                  <span className="text-[11px] text-white/35 w-5">{index + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-white/85 truncate">
                      {it.kind === "media" ? it.mediaAsset?.name ?? "medio" : it.widgetType ?? it.kind}
                    </div>
                    <div className="text-[11px] text-white/40">{Math.round(it.durationMs / 1000)} s</div>
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" className="h-6 px-1.5" onClick={() => move(index, -1)}>
                        <ChevronUp size={13} />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-6 px-1.5" onClick={() => move(index, 1)}>
                        <ChevronDown size={13} />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-6 px-1.5 text-red-300" onClick={() => removeItem(it.id)}>
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        )}
      </SectionCard>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

const PRESETS: Record<string, { name: string; zones: { name: string; x: number; y: number; width: number; height: number; widgetType: string }[] }> = {
  "una-zona": { name: "Una zona", zones: [{ name: "Principal", x: 0, y: 0, width: 1, height: 1, widgetType: "live-stream" }] },
  "dos-columnas": {
    name: "Dos columnas",
    zones: [
      { name: "Izquierda", x: 0, y: 0, width: 0.5, height: 1, widgetType: "promotions" },
      { name: "Derecha", x: 0.5, y: 0, width: 0.5, height: 1, widgetType: "live-stream" },
    ],
  },
  "video-sidebar": {
    name: "Vídeo + sidebar",
    zones: [
      { name: "Vídeo", x: 0, y: 0, width: 0.72, height: 1, widgetType: "live-stream" },
      { name: "Menú", x: 0.72, y: 0, width: 0.28, height: 0.7, widgetType: "menu" },
      { name: "Reloj", x: 0.72, y: 0.7, width: 0.28, height: 0.3, widgetType: "clock" },
    ],
  },
  mosaico: {
    name: "Mosaico",
    zones: [
      { name: "Vídeo", x: 0, y: 0, width: 0.5, height: 0.7, widgetType: "live-stream" },
      { name: "Promos", x: 0.5, y: 0, width: 0.5, height: 0.35, widgetType: "promotions" },
      { name: "Plato", x: 0.5, y: 0.35, width: 0.5, height: 0.35, widgetType: "dish" },
      { name: "Ticker", x: 0, y: 0.7, width: 1, height: 0.3, widgetType: "ticker" },
    ],
  },
  "ticker-inferior": {
    name: "Ticker inferior",
    zones: [
      { name: "Contenido", x: 0, y: 0, width: 1, height: 0.85, widgetType: "playlist" },
      { name: "Ticker", x: 0, y: 0.85, width: 1, height: 0.15, widgetType: "ticker" },
    ],
  },
}

function LayoutsTab({ canEdit }: { canEdit: boolean }) {
  const { items, load } = useList<Layout>("/api/admin/layouts")
  const [name, setName] = useState("")
  const [preset, setPreset] = useState("video-sidebar")
  const [aspect, setAspect] = useState("16:9")
  const [preview, setPreview] = useState<Layout | null>(null)
  const { toast } = useToast()

  const create = async () => {
    if (!name.trim()) return
    const p = PRESETS[preset]
    try {
      await postJSON("/api/admin/layouts", { name: name.trim(), aspectRatio: aspect, zones: p.zones })
      setName("")
      load()
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    }
  }

  const publish = async (l: Layout, status: "published" | "draft") => {
    await postJSON(`/api/admin/layouts/${l.id}/publish`, { status }).catch(() => {})
    load()
  }

  const openPreview = async (l: Layout) => {
    const d = await getJSON<{ item: Layout }>(`/api/admin/layouts/${l.id}`).catch(() => null)
    if (d) setPreview(d.item)
  }

  return (
    <div className="space-y-3">
      <SectionCard
        title="Layouts por zonas"
        action={
          canEdit && (
            <div className="flex flex-wrap gap-2">
              <Input placeholder="Nombre" value={name} onChange={(e) => setName(e.target.value)} className="h-8 w-36" />
              <select className={selectCls + " h-8 max-w-[150px]"} value={preset} onChange={(e) => setPreset(e.target.value)}>
                {Object.entries(PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.name}
                  </option>
                ))}
              </select>
              <select className={selectCls + " h-8 max-w-[90px]"} value={aspect} onChange={(e) => setAspect(e.target.value)}>
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
                <option value="1:1">1:1</option>
              </select>
              <Button size="sm" onClick={create} className="bg-amber-500 text-black hover:bg-amber-400">
                <Plus size={14} />
              </Button>
            </div>
          )
        }
      >
        {(items ?? []).length === 0 && <Empty text="Sin layouts: las pantallas usan la vista clásica" />}
        {(items ?? []).map((l) => (
          <div key={l.id} className={rowCls}>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-white/90">{l.name}</div>
              <div className="text-[11px] text-white/40">
                {l.aspectRatio} · {l._count?.zones ?? 0} zonas · v{l.version}
              </div>
            </div>
            <Badge variant="outline" className={`text-[10px] ${l.status === "published" ? "text-emerald-300 border-emerald-500/30" : "text-amber-300 border-amber-500/30"}`}>
              {l.status}
            </Badge>
            <Button size="sm" variant="ghost" onClick={() => openPreview(l)}>
              <Eye size={13} /> Ver
            </Button>
            {canEdit && (
              <Button size="sm" variant="ghost" onClick={() => publish(l, l.status === "published" ? "draft" : "published")}>
                {l.status === "published" ? <Pause size={13} /> : <Play size={13} />}
              </Button>
            )}
          </div>
        ))}
      </SectionCard>

      {preview && (
        <SectionCard title={`Previsualización · ${preview.name}`}>
          <div className="relative w-full max-w-2xl mx-auto bg-black/50 border border-white/10" style={{ aspectRatio: preview.aspectRatio.replace(":", " / ") }}>
            {(preview.zones ?? []).map((z) => (
              <div
                key={z.id}
                className="absolute border border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-200 flex items-center justify-center"
                style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.width * 100}%`, height: `${z.height * 100}%` }}
              >
                {z.name} · {z.widgetType}
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Programación
// ---------------------------------------------------------------------------

function ScheduleTab({ canEdit }: { canEdit: boolean }) {
  const { items, load } = useList<Rule>("/api/admin/schedule-rules")
  const screens = useItems<ScreenOpt>("/api/admin/screens")
  const groups = useItems<GroupOpt>("/api/admin/screen-groups")
  const channels = useItems<Channel>("/api/admin/channels")
  const playlists = useItems<Playlist>("/api/admin/playlists")
  const layouts = useItems<Layout>("/api/admin/layouts")
  const [form, setForm] = useState({
    name: "",
    targetType: "all",
    targetId: "",
    weekdays: "*",
    startTime: "",
    endTime: "",
    priority: 10,
    playlistId: "",
    layoutId: "",
  })
  const { toast } = useToast()

  const create = async () => {
    if (!form.name.trim()) return toast({ title: "Nombre requerido", variant: "destructive" })
    const body: Record<string, unknown> = {
      name: form.name.trim(),
      targetType: form.targetType,
      weekdays: form.weekdays || "*",
      priority: Number(form.priority),
      kind: "content",
    }
    if (form.targetType === "screen") body.screenId = form.targetId
    if (form.targetType === "group") body.groupId = form.targetId
    if (form.targetType === "channel") body.channelId = form.targetId
    if (form.startTime && form.endTime) {
      body.startTime = form.startTime
      body.endTime = form.endTime
    }
    if (form.playlistId) body.playlistId = form.playlistId
    if (form.layoutId) body.layoutId = form.layoutId
    try {
      await postJSON("/api/admin/schedule-rules", body)
      setForm({ ...form, name: "" })
      load()
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    }
  }

  const targetOptions =
    form.targetType === "screen" ? (screens ?? []) : form.targetType === "group" ? (groups ?? []) : form.targetType === "channel" ? (channels ?? []) : []

  return (
    <div className="space-y-3">
      {canEdit && (
        <SectionCard title="Nueva regla de programación">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <Field label="Nombre">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Alcance">
              <select
                className={selectCls}
                value={form.targetType}
                onChange={(e) => setForm({ ...form, targetType: e.target.value, targetId: "" })}
              >
                <option value="all">Todas</option>
                <option value="screen">Pantalla</option>
                <option value="group">Grupo</option>
                <option value="channel">Canal</option>
              </select>
            </Field>
            {form.targetType !== "all" && (
              <Field label="Destino">
                <select className={selectCls} value={form.targetId} onChange={(e) => setForm({ ...form, targetId: e.target.value })}>
                  <option value="">Elegir…</option>
                  {targetOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {"code" in o ? `${o.code} · ${o.name}` : o.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Días (0=dom … 6=sáb)">
              <Input value={form.weekdays} onChange={(e) => setForm({ ...form, weekdays: e.target.value })} placeholder="1-5 o *" />
            </Field>
            <Field label="Desde">
              <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
            </Field>
            <Field label="Hasta">
              <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
            </Field>
            <Field label="Prioridad">
              <Input type="number" value={form.priority} onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })} />
            </Field>
            <Field label="Playlist">
              <select className={selectCls} value={form.playlistId} onChange={(e) => setForm({ ...form, playlistId: e.target.value })}>
                <option value="">Mantener</option>
                {(playlists ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Layout">
              <select className={selectCls} value={form.layoutId} onChange={(e) => setForm({ ...form, layoutId: e.target.value })}>
                <option value="">Mantener</option>
                {(layouts ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Button onClick={create} className="bg-amber-500 text-black hover:bg-amber-400 mt-2">
            <Plus size={14} /> Crear regla
          </Button>
        </SectionCard>
      )}

      <SectionCard title="Reglas">
        {(items ?? []).length === 0 && <Empty text="Sin programación" />}
        {(items ?? []).map((r) => (
          <div key={r.id} className={rowCls}>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-white/90">
                {r.name} <span className="text-[11px] text-white/40">· prioridad {r.priority}</span>
              </div>
              <div className="text-[11px] text-white/40">
                {r.targetType}
                {r.screen ? ` ${r.screen.code}` : r.group ? ` ${r.group.name}` : r.channel ? ` ${r.channel.name}` : ""} · días {r.weekdays} ·{" "}
                {r.startTime && r.endTime ? `${r.startTime}–${r.endTime}` : "todo el día"} · {r.playlist?.name ?? "sin playlist"}
              </div>
            </div>
            <Badge variant="outline" className={`text-[10px] ${r.enabled ? "text-emerald-300 border-emerald-500/30" : "text-white/40 border-white/15"}`}>
              {r.enabled ? "activa" : "pausada"}
            </Badge>
            {canEdit && (
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={async () => {
                  await putJSON(`/api/admin/schedule-rules/${r.id}`, { enabled: !r.enabled }).catch(() => {})
                  load()
                }}>
                  {r.enabled ? <Pause size={13} /> : <Play size={13} />}
                </Button>
                <Button size="sm" variant="ghost" className="text-red-300" onClick={async () => {
                  await deleteJSON(`/api/admin/schedule-rules/${r.id}`).catch(() => {})
                  load()
                }}>
                  <Trash2 size={13} />
                </Button>
              </div>
            )}
          </div>
        ))}
      </SectionCard>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fuentes de vídeo
// ---------------------------------------------------------------------------

function StreamsTab({ canEdit }: { canEdit: boolean }) {
  const { items, load } = useList<StreamSource>("/api/admin/stream-sources")
  const [name, setName] = useState("")
  const [type, setType] = useState("rtmp_local")
  const [hlsUrl, setHlsUrl] = useState("")
  const [newKey, setNewKey] = useState<{ name: string; app: string; key: string } | null>(null)
  const [statuses, setStatuses] = useState<Record<string, { live: boolean; viewers: number; resolution: string | null; bitrateKbps: number | null }>>({})
  const { toast } = useToast()

  const refreshStatus = useCallback(async () => {
    const d = await getJSON<{ sources?: { id: string; live: boolean; viewers: number; resolution: string | null; bitrateKbps: number | null }[] }>(
      "/api/stream/status"
    ).catch(() => null)
    if (!d?.sources) return
    const map: Record<string, { live: boolean; viewers: number; resolution: string | null; bitrateKbps: number | null }> = {}
    for (const s of d.sources) map[s.id] = s
    setStatuses(map)
  }, [])

  useEffect(() => {
    let cancelled = false
    const tick = () => {
      if (!cancelled) void refreshStatus()
    }
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 10_000)
    return () => {
      cancelled = true
      clearTimeout(first)
      clearInterval(id)
    }
  }, [refreshStatus])

  const create = async () => {
    if (!name.trim()) return
    try {
      const res = await postJSON<{ streamKey: string | null; publish: { app: string } | null }>("/api/admin/stream-sources", {
        name: name.trim(),
        type,
        hlsUrl: hlsUrl || undefined,
      })
      if (res.streamKey && res.publish) setNewKey({ name: name.trim(), app: res.publish.app, key: res.streamKey })
      setName("")
      setHlsUrl("")
      load()
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    }
  }

  const rotate = async (s: StreamSource) => {
    if (!confirm(`¿Rotar la clave de «${s.name}»? OBS deberá actualizarse; las demás fuentes no se ven afectadas.`)) return
    try {
      const res = await postJSON<{ streamKey: string; publish: { app: string } }>(`/api/admin/stream-sources/${s.id}/rotate`, {})
      setNewKey({ name: s.name, app: res.publish.app, key: res.streamKey })
      load()
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    }
  }

  return (
    <div className="space-y-3">
      {canEdit && (
        <SectionCard title="Nueva fuente de vídeo">
          <div className="flex flex-wrap gap-2 items-end">
            <Field label="Nombre">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Cocina, Terraza…" />
            </Field>
            <Field label="Tipo">
              <select className={selectCls + " max-w-[150px]"} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="rtmp_local">RTMP local (OBS)</option>
                <option value="hls">HLS externo</option>
                <option value="mp4">MP4 de la biblioteca</option>
                <option value="external_url">URL externa</option>
              </select>
            </Field>
            {type !== "rtmp_local" && (
              <Field label="URL HLS/MP4">
                <Input value={hlsUrl} onChange={(e) => setHlsUrl(e.target.value)} placeholder="https://…" className="w-72" />
              </Field>
            )}
            <Button onClick={create} className="bg-amber-500 text-black hover:bg-amber-400">
              <Plus size={14} /> Crear
            </Button>
          </div>
        </SectionCard>
      )}

      {newKey && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4 space-y-2">
          <div className="flex items-center gap-2 text-emerald-300 font-semibold text-sm">
            <KeyRound size={15} /> Clave de «{newKey.name}» — se muestra UNA sola vez
          </div>
          <div className="text-xs text-white/60">
            En OBS → Ajustes → Emisión → Servicio personalizado: servidor <code className="text-emerald-200">rtmp://&lt;IP-LAN&gt;:1935/{newKey.app}</code> y
            clave:
          </div>
          <code className="block break-all rounded-md bg-black/40 px-3 py-2 text-emerald-200 text-sm">{newKey.key}</code>
          <Button size="sm" variant="ghost" onClick={() => setNewKey(null)}>
            Ya la guardé
          </Button>
        </div>
      )}

      <SectionCard title="Fuentes">
        {(items ?? []).length === 0 && <Empty text="Sin fuentes: se usa la clave global de Transmisión" />}
        {(items ?? []).map((s) => {
          const st = statuses[s.id]
          return (
            <div key={s.id} className={rowCls}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white/90">{s.name}</span>
                  <Badge variant="outline" className="text-[10px] text-white/50 border-white/15">
                    {s.type}
                  </Badge>
                  {s.hasKey && <span className="text-[10px] text-white/35">clave {s.keyPrefix}****</span>}
                </div>
                <div className="text-[11px] text-white/40">
                  {st ? (
                    st.live ? (
                      <span className="text-emerald-300">EN VIVO · {st.viewers} espectador(es) {st.resolution ? `· ${st.resolution}` : ""} {st.bitrateKbps ? `· ${st.bitrateKbps} kbps` : ""}</span>
                    ) : (
                      "sin publicador"
                    )
                  ) : (
                    "estado desconocido (stream-service)"
                  )}{" "}
                  · {s.uses} uso(s)
                </div>
              </div>
              {canEdit && s.type === "rtmp_local" && (
                <Button size="sm" variant="ghost" onClick={() => rotate(s)} title="Rotar clave">
                  <RotateCw size={13} />
                </Button>
              )}
              {canEdit && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-300"
                  onClick={async () => {
                    if (!confirm(`¿Eliminar «${s.name}»?`)) return
                    await deleteJSON(`/api/admin/stream-sources/${s.id}?force=1`).catch(() => {})
                    load()
                  }}
                >
                  <Trash2 size={13} />
                </Button>
              )}
            </div>
          )
        })}
      </SectionCard>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Emergencia
// ---------------------------------------------------------------------------

function EmergencyTab({ canEdit }: { canEdit: boolean }) {
  const { items, load } = useList<Emergency>("/api/admin/emergency")
  const screens = useItems<ScreenOpt>("/api/admin/screens")
  const groups = useItems<GroupOpt>("/api/admin/screen-groups")
  const [scopeType, setScopeType] = useState("all")
  const [scopeId, setScopeId] = useState("")
  const [message, setMessage] = useState("")
  const [minutes, setMinutes] = useState(10)
  const { toast } = useToast()

  const send = async () => {
    if (!message.trim()) return toast({ title: "Mensaje requerido", variant: "destructive" })
    try {
      await postJSON("/api/admin/emergency", {
        scopeType,
        scopeId: scopeType === "all" ? undefined : scopeId || undefined,
        message: message.trim(),
        durationMinutes: Number(minutes),
      })
      setMessage("")
      load()
      toast({ title: "Emergencia publicada" })
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" })
    }
  }

  const options = scopeType === "screen" ? (screens ?? []) : scopeType === "group" ? (groups ?? []) : []

  return (
    <div className="space-y-3">
      {canEdit && (
        <SectionCard title="Nuevo mensaje de emergencia">
          <div className="flex flex-wrap gap-2 items-end">
            <Field label="Alcance">
              <select className={selectCls + " max-w-[140px]"} value={scopeType} onChange={(e) => setScopeType(e.target.value)}>
                <option value="all">Todas</option>
                <option value="group">Grupo</option>
                <option value="screen">Pantalla</option>
              </select>
            </Field>
            {scopeType !== "all" && (
              <Field label="Destino">
                <select className={selectCls + " max-w-[200px]"} value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
                  <option value="">Elegir…</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {"code" in o ? `${o.code} · ${o.name}` : o.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Mensaje">
              <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Cierre por mantenimiento" className="w-64" />
            </Field>
            <Field label="Minutos">
              <Input type="number" min={1} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="w-20" />
            </Field>
            <Button onClick={send} className="bg-red-500 text-white hover:bg-red-400">
              <Siren size={14} /> Publicar
            </Button>
          </div>
        </SectionCard>
      )}

      <SectionCard title="Emergencias activas">
        {(items ?? []).length === 0 && <Empty text="Ninguna" />}
        {(items ?? []).map((e) => (
          <div key={e.id} className={rowCls}>
            <div className="flex-1 min-w-0">
              <div className="text-sm text-white/90">{e.message}</div>
              <div className="text-[11px] text-white/40">
                {e.scopeType} · prioridad {e.priority} · expira {new Date(e.expiresAt).toLocaleString()}
              </div>
            </div>
            {canEdit && (
              <Button size="sm" variant="ghost" className="text-red-300" onClick={async () => {
                await deleteJSON(`/api/admin/emergency/${e.id}`).catch(() => {})
                load()
              }}>
                Retirar
              </Button>
            )}
          </div>
        ))}
      </SectionCard>
    </div>
  )
}
