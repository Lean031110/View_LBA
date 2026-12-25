/**
 * ViewLBA — Validación (Zod) de las entidades de cartelería multipantalla.
 *
 * Todo lo que el admin envía se valida AQUÍ antes de tocar la DB. Los widgets
 * y layouts son DECLARATIVOS: no se acepta HTML/JS arbitrario ni URLs
 * peligrosas (solo http(s) o rutas internas /api/...). La configuración se
 * guarda como JSON y se revalida al construir la publicación.
 */
import { z } from "zod"
import { safeUrl, hexColor, hhmm } from "@/lib/validators"

const slug = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug inválido (minúsculas, números y guiones)")

const id = z.string().trim().min(1).max(64)
const optionalId = z.string().trim().min(1).max(64).nullable().optional()

/** Subconjunto de PublicSettings que un canal/pantalla puede sobrescribir. */
export const PRESENTATION_OVERRIDE_KEYS = [
  "restaurantName",
  "logoUrl",
  "logoSize",
  "logoPosition",
  "clockFormat",
  "showDate",
  "showSeconds",
  "showDay",
  "timezone",
  "language",
  "streamEnabled",
  "streamSource",
  "streamUrl",
  "streamProtocol",
  "autoplay",
  "fallbackType",
  "fallbackMessage",
  "fallbackImageUrl",
  "fallbackVideoUrl",
  "audioVolume",
  "audioMuted",
  "tickerEnabled",
  "tickerSpeed",
  "tickerPaused",
  "primaryColor",
  "accentColor",
  "bgColor",
  "surfaceColor",
  "fontScale",
  "streamRatio",
  "animationsEnabled",
  "animationSpeed",
  "showPromotions",
  "showDish",
  "showSocials",
  "showSchedule",
  "showTicker",
] as const

export type PresentationOverrideKey = (typeof PRESENTATION_OVERRIDE_KEYS)[number]

const presentationOverrides = z
  .record(z.string(), z.unknown())
  .superRefine((obj, ctx) => {
    const allowed = new Set<string>(PRESENTATION_OVERRIDE_KEYS)
    for (const [k, v] of Object.entries(obj)) {
      if (!allowed.has(k)) {
        ctx.addIssue({ code: "custom", message: `Override no permitido: ${k}`, path: [k] })
        continue
      }
      // Nunca aceptar secretos ni URLs javascript:/data: en overrides
      if (k === "logoUrl" || k === "streamUrl" || k === "fallbackImageUrl" || k === "fallbackVideoUrl") {
        if (v !== null && typeof v !== "string") {
          ctx.addIssue({ code: "custom", message: `${k} debe ser URL o null`, path: [k] })
          continue
        }
        if (typeof v === "string" && v.length > 0 && !safeUrl.safeParse(v).success) {
          ctx.addIssue({ code: "custom", message: `${k} debe ser http(s):// o /api/...`, path: [k] })
        }
      }
      if ((k === "primaryColor" || k === "accentColor" || k === "bgColor" || k === "surfaceColor") && typeof v === "string") {
        if (!hexColor.safeParse(v).success) {
          ctx.addIssue({ code: "custom", message: `${k} debe ser color hex`, path: [k] })
        }
      }
      if (typeof v === "string" && v.length > 500) {
        ctx.addIssue({ code: "custom", message: `${k} demasiado largo`, path: [k] })
      }
    }
  })
  .nullable()
  .optional()

/** Overrides que acepta una pantalla (mismas claves + presentación). */
export const screenAssignment = z.object({
  groupId: optionalId,
  channelId: optionalId,
  orientation: z.enum(["landscape", "portrait", "square"]).optional(),
  themeId: z.string().trim().max(64).nullable().optional(),
  layoutId: optionalId,
  playlistId: optionalId,
  streamSourceId: optionalId,
  volume: z.number().int().min(0).max(100).nullable().optional(),
  muted: z.boolean().nullable().optional(),
  overrides: presentationOverrides,
})

export const channelCreate = z.object({
  slug,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  active: z.boolean().optional(),
  timezone: z.string().trim().max(64).nullable().optional(),
  themeId: z.string().trim().max(64).nullable().optional(),
  layoutId: optionalId,
  playlistId: optionalId,
  streamSourceId: optionalId,
  volume: z.number().int().min(0).max(100).optional(),
  muted: z.boolean().optional(),
  tickerEnabled: z.boolean().optional(),
  overrides: presentationOverrides,
})

export const channelUpdate = channelCreate.partial()

export const screenGroupCreate = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  color: hexColor.nullable().optional(),
  order: z.number().int().min(0).max(10000).optional(),
})

// ---------------------------------------------------------------------------
// Biblioteca multimedia
// ---------------------------------------------------------------------------

export const mediaUpdate = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  folder: z.string().trim().max(120).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  favorite: z.boolean().optional(),
  status: z.enum(["ready", "missing", "rejected"]).optional(),
})

// ---------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------

export const WIDGET_TYPES = [
  "clock",
  "image",
  "video",
  "live-stream",
  "playlist",
  "ticker",
  "promotions",
  "dish",
  "menu",
  "text",
  "qr",
  "socials",
  "logo",
  "schedule",
] as const

export type WidgetType = (typeof WIDGET_TYPES)[number]

/** Config por widget: SOLO claves conocidas y valores acotados. */
export const widgetConfigSchema = z
  .record(z.string(), z.unknown())
  .superRefine((cfg, ctx) => {
    const text = (k: string, max = 500) => {
      const v = cfg[k]
      if (v !== undefined && (typeof v !== "string" || v.length > max)) {
        ctx.addIssue({ code: "custom", message: `${k} debe ser texto (≤${max})`, path: [k] })
      }
    }
    const url = (k: string) => {
      const v = cfg[k]
      if (v !== undefined && v !== null && (typeof v !== "string" || !safeUrl.safeParse(v).success)) {
        ctx.addIssue({ code: "custom", message: `${k} debe ser http(s):// o /api/...`, path: [k] })
      }
    }
    const bool = (k: string) => {
      const v = cfg[k]
      if (v !== undefined && typeof v !== "boolean") {
        ctx.addIssue({ code: "custom", message: `${k} debe ser booleano`, path: [k] })
      }
    }
    const num = (k: string, min: number, max: number) => {
      const v = cfg[k]
      if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)) {
        ctx.addIssue({ code: "custom", message: `${k} debe ser número ${min}..${max}`, path: [k] })
      }
    }
    text("text", 2000)
    text("title", 200)
    text("subtitle", 300)
    text("label", 120)
    url("imageUrl")
    url("videoUrl")
    url("url")
    bool("showDate")
    bool("showTime")
    bool("showSeconds")
    bool("compact")
    num("fontSize", 8, 200)
    num("speed", 10, 500)
    num("maxItems", 1, 50)
    num("refreshSeconds", 10, 86400)
    // Rechazo explícito de HTML/JS en cualquier widget declarativo
    for (const key of ["html", "script", "javascript", "onClick", "onLoad"]) {
      if (key in cfg) ctx.addIssue({ code: "custom", message: `Clave no permitida: ${key}`, path: [key] })
    }
  })

export const playlistCreate = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  active: z.boolean().optional(),
  loopMode: z.enum(["loop", "once"]).optional(),
  shuffle: z.boolean().optional(),
})

export const playlistUpdate = playlistCreate.partial()

const playlistItemBase = z.object({
    kind: z.enum(["media", "widget", "stream", "message", "page"]),
    mediaAssetId: optionalId,
    streamSourceId: optionalId,
    widgetType: z.enum(WIDGET_TYPES).nullable().optional(),
    config: widgetConfigSchema.optional(),
    orderIndex: z.number().int().min(0).max(10000).optional(),
    durationMs: z.number().int().min(500).max(24 * 60 * 60 * 1000).optional(),
    transition: z.enum(["fade", "slide", "none"]).optional(),
    fit: z.enum(["cover", "contain"]).optional(),
    enabled: z.boolean().optional(),
    validFrom: z.string().datetime({ offset: true }).nullable().optional(),
    validUntil: z.string().datetime({ offset: true }).nullable().optional(),
  })

export const playlistItemCreate = playlistItemBase.superRefine((v, ctx) => {
    if (v.kind === "media" && !v.mediaAssetId) {
      ctx.addIssue({ code: "custom", message: "kind=media requiere mediaAssetId", path: ["mediaAssetId"] })
    }
    if (v.kind === "stream" && !v.streamSourceId) {
      ctx.addIssue({ code: "custom", message: "kind=stream requiere streamSourceId", path: ["streamSourceId"] })
    }
    if (v.kind === "widget" && !v.widgetType) {
      ctx.addIssue({ code: "custom", message: "kind=widget requiere widgetType", path: ["widgetType"] })
    }
    if (v.kind === "message" && !v.config?.text) {
      ctx.addIssue({ code: "custom", message: "kind=message requiere config.text", path: ["config", "text"] })
    }
  })

export const playlistItemUpdate = playlistItemBase.partial()

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

export const layoutZoneSchema = z.object({
  name: z.string().trim().min(1).max(80),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0.01).max(1),
  height: z.number().min(0.01).max(1),
  zIndex: z.number().int().min(0).max(100).optional(),
  widgetType: z.enum(WIDGET_TYPES),
  config: widgetConfigSchema.optional(),
  fit: z.enum(["cover", "contain"]).optional(),
  opacity: z.number().min(0).max(1).optional(),
  visible: z.boolean().optional(),
})

export const layoutCreate = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  aspectRatio: z.enum(["16:9", "9:16", "1:1"]).optional(),
  background: hexColor.nullable().optional(),
  status: z.enum(["draft", "published", "archived"]).optional(),
  zones: z.array(layoutZoneSchema).max(20).optional(),
})

export const layoutUpdate = layoutCreate.partial()

// ---------------------------------------------------------------------------
// Programación
// ---------------------------------------------------------------------------

const scheduleRuleBase = z.object({
    name: z.string().trim().min(1).max(120),
    enabled: z.boolean().optional(),
    targetType: z.enum(["screen", "group", "channel", "all"]),
    screenId: optionalId,
    groupId: optionalId,
    channelId: optionalId,
    weekdays: z
      .string()
      .trim()
      .max(64)
      .regex(/^(\*|[0-6](?:-[0-6])?(?:,[0-6](?:-[0-6])?)*)$/, "Días inválidos (0-6, rangos, *)")
      .optional(),
    startDate: z.string().datetime({ offset: true }).nullable().optional(),
    endDate: z.string().datetime({ offset: true }).nullable().optional(),
    startTime: hhmm.nullable().optional(),
    endTime: hhmm.nullable().optional(),
    timezone: z.string().trim().max(64).optional(),
    priority: z.number().int().min(0).max(1000).optional(),
    kind: z.enum(["content", "filler", "emergency"]).optional(),
    playlistId: optionalId,
    layoutId: optionalId,
    themeId: z.string().trim().max(64).nullable().optional(),
    message: z.string().trim().max(500).nullable().optional(),
  })

export const scheduleRuleCreate = scheduleRuleBase.superRefine((v, ctx) => {
    if (v.targetType === "screen" && !v.screenId) ctx.addIssue({ code: "custom", message: "targetType=screen requiere screenId", path: ["screenId"] })
    if (v.targetType === "group" && !v.groupId) ctx.addIssue({ code: "custom", message: "targetType=group requiere groupId", path: ["groupId"] })
    if (v.targetType === "channel" && !v.channelId) ctx.addIssue({ code: "custom", message: "targetType=channel requiere channelId", path: ["channelId"] })
    if ((v.startTime && !v.endTime) || (!v.startTime && v.endTime)) {
      ctx.addIssue({ code: "custom", message: "startTime y endTime deben ir juntos", path: ["endTime"] })
    }
    if (v.startDate && v.endDate && Date.parse(v.startDate) > Date.parse(v.endDate)) {
      ctx.addIssue({ code: "custom", message: "startDate no puede ser posterior a endDate", path: ["endDate"] })
    }
  })

export const scheduleRuleUpdate = scheduleRuleBase.partial()

// ---------------------------------------------------------------------------
// Fuentes de vídeo
// ---------------------------------------------------------------------------

const streamSourceBase = z.object({
    name: z.string().trim().min(1).max(120),
    type: z.enum(["rtmp_local", "hls", "mp4", "external_url"]),
    active: z.boolean().optional(),
    app: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[a-z0-9_-]+$/, "app inválida")
      .optional(),
    hlsUrl: safeUrl.nullable().optional(),
    fileMediaId: optionalId,
    fallbackType: z.enum(["message", "image", "video", "playlist"]).optional(),
    fallbackMessage: z.string().trim().max(500).nullable().optional(),
    fallbackImageUrl: safeUrl.nullable().optional(),
    fallbackVideoUrl: safeUrl.nullable().optional(),
    reconnectPolicy: z.enum(["exponential", "manual"]).optional(),
    maxReconnectMs: z.number().int().min(1000).max(120000).optional(),
  })

export const streamSourceCreate = streamSourceBase.superRefine((v, ctx) => {
    if (v.type === "hls" && !v.hlsUrl) ctx.addIssue({ code: "custom", message: "type=hls requiere hlsUrl", path: ["hlsUrl"] })
    if (v.type === "mp4" && !v.fileMediaId && !v.hlsUrl) {
      ctx.addIssue({ code: "custom", message: "type=mp4 requiere fileMediaId o hlsUrl", path: ["fileMediaId"] })
    }
    if (v.type === "external_url" && !v.hlsUrl) ctx.addIssue({ code: "custom", message: "type=external_url requiere hlsUrl", path: ["hlsUrl"] })
  })

export const streamSourceUpdate = streamSourceBase.partial()

// ---------------------------------------------------------------------------
// Emergencia
// ---------------------------------------------------------------------------

export const emergencyCreate = z
  .object({
    scopeType: z.enum(["screen", "group", "all"]),
    scopeId: optionalId,
    message: z.string().trim().min(1).max(500),
    mediaAssetId: optionalId,
    priority: z.number().int().min(0).max(1000).optional(),
    durationMinutes: z.number().int().min(1).max(24 * 60).optional(),
    expiresAt: z.string().datetime({ offset: true }).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.scopeType === "screen" && !v.scopeId) ctx.addIssue({ code: "custom", message: "scopeType=screen requiere scopeId", path: ["scopeId"] })
    if (v.scopeType === "group" && !v.scopeId) ctx.addIssue({ code: "custom", message: "scopeType=group requiere scopeId", path: ["scopeId"] })
    if (!v.durationMinutes && !v.expiresAt) {
      ctx.addIssue({ code: "custom", message: "Indica durationMinutes o expiresAt", path: ["durationMinutes"] })
    }
  })

export const screenReport = z.object({
  resolution: z.string().trim().max(32).optional(),
  playerVersion: z.string().trim().max(64).optional(),
  orientation: z.enum(["landscape", "portrait", "square"]).optional(),
})
