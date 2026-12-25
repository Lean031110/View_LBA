/**
 * ViewLBA — Tipos del motor de cartelería multipantalla (v3.3).
 *
 * El servidor calcula una PUBLICACIÓN EFECTIVA por identidad de pantalla.
 * El player solo descarga, valida y renderiza. Nada de secretos aquí.
 */
import type { PublicTheme, PublicLicenseInfo, PublicSettings } from "@/lib/types"

// ---------------------------------------------------------------------------
// Configuración efectiva (resolver puro)
// ---------------------------------------------------------------------------

/** Valores de configuración de UNA fuente (default / canal / pantalla). */
export interface ConfigSource {
  themeId?: string | null
  layoutId?: string | null
  playlistId?: string | null
  streamSourceId?: string | null
  volume?: number | null
  muted?: boolean | null
  tickerEnabled?: boolean | null
  timezone?: string | null
  orientation?: string | null
  /** Overrides de presentación (subconjunto validado de PublicSettings). */
  settings?: Record<string, unknown> | null
}

export type ConfigKey = keyof Omit<ConfigSource, "settings">

/** Precedencia aplicada por campo: override de pantalla > canal > default. */
export type Precedence = "screen" | "channel" | "default"

export interface EffectiveConfig {
  themeId: string
  layoutId: string | null
  playlistId: string | null
  streamSourceId: string | null
  volume: number
  muted: boolean
  tickerEnabled: boolean
  timezone: string
  orientation: string
  settings: Record<string, unknown>
  precedence: Record<ConfigKey | "settings", Precedence>
}

// ---------------------------------------------------------------------------
// Programación
// ---------------------------------------------------------------------------

export interface ScheduleRuleInput {
  id: string
  name: string
  enabled: boolean
  targetType: string
  screenId: string | null
  groupId: string | null
  channelId: string | null
  weekdays: string
  startDate: Date | string | null
  endDate: Date | string | null
  startTime: string | null
  endTime: string | null
  timezone: string
  priority: number
  kind: string
  playlistId: string | null
  layoutId: string | null
  themeId: string | null
  message: string | null
}

export interface ScheduleContext {
  now: Date
  screenId: string
  groupId: string | null
  channelId: string | null
  /** Zona del restaurante cuando la regla no define una. */
  defaultTimezone: string
}

export interface ScheduleDecision {
  rule: ScheduleRuleInput
  reason: string
  /** Todas las reglas que coincidían, ordenadas por prioridad. */
  candidates: string[]
}

// ---------------------------------------------------------------------------
// Emergencia
// ---------------------------------------------------------------------------

export interface EmergencyInput {
  id: string
  scopeType: string
  scopeId: string | null
  message: string
  mediaAssetId: string | null
  priority: number
  startsAt: Date | string
  expiresAt: Date | string
  active: boolean
  createdAt?: Date | string
}

export interface EmergencyDTO {
  id: string
  message: string
  mediaUrl: string | null
  priority: number
  expiresAt: string
}

// ---------------------------------------------------------------------------
// Publicación (lo que recibe la TV)
// ---------------------------------------------------------------------------

export interface LayoutZoneDTO {
  id: string
  name: string
  x: number
  y: number
  width: number
  height: number
  zIndex: number
  widgetType: string
  config: Record<string, unknown>
  fit: string
  opacity: number
  visible: boolean
}

export interface LayoutDTO {
  id: string
  name: string
  aspectRatio: string
  canvasWidth: number
  canvasHeight: number
  background: string | null
  status: string
  version: number
  zones: LayoutZoneDTO[]
}

export interface PlaylistItemDTO {
  id: string
  kind: string
  mediaAssetId: string | null
  mediaUrl: string | null
  mimeType: string | null
  streamSourceId: string | null
  widgetType: string | null
  config: Record<string, unknown>
  orderIndex: number
  durationMs: number
  transition: string
  fit: string
  enabled: boolean
}

export interface PlaylistDTO {
  id: string
  name: string
  loopMode: string
  shuffle: boolean
  version: number
  items: PlaylistItemDTO[]
}

export interface StreamSourcePublic {
  id: string
  name: string
  type: string
  /** URL de reproducción SEGURA (proxy same-origin). Nunca incluye la clave. */
  playbackUrl: string | null
  /**
   * Vencimiento (epoch ms) del token embebido en `playbackUrl`. El player pide
   * uno nuevo a /api/screen/stream-token antes de que caduque: la URL puede
   * cambiar sin que cambie la VERSIÓN del bundle (ETag estable).
   */
  tokenExpiresAt: number | null
  hlsUrl: string | null
  fallbackType: string
  fallbackMessage: string | null
  fallbackImageUrl: string | null
  fallbackVideoUrl: string | null
  reconnectPolicy: string
  maxReconnectMs: number
}

export interface ScreenBundle {
  version: string
  screen: {
    id: string
    code: string
    name: string
    location: string | null
    orientation: string
    resolution: string | null
    groupId: string | null
    channelId: string | null
  }
  channel: { id: string; slug: string; name: string } | null
  effective: EffectiveConfig
  theme: PublicTheme
  layout: LayoutDTO | null
  playlist: PlaylistDTO | null
  stream: StreamSourcePublic | null
  schedule: { active: { id: string; name: string; reason: string } | null }
  emergency: EmergencyDTO | null
  content: {
    promotions: unknown[]
    dishes: unknown[]
    schedules: unknown[]
    socials: unknown[]
    ticker: unknown[]
  }
  settings: PublicSettings
  license: PublicLicenseInfo
  /** Assets que el player puede precargar (URLs same-origin, sin secretos). */
  assets: { url: string; kind: string }[]
  reasons: string[]
  serverTime: string
}
