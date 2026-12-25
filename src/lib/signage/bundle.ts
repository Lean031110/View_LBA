/**
 * ViewLBA — Constructor de la PUBLICACIÓN por pantalla (servidor).
 *
 * Toma la identidad autenticada de la pantalla y produce el bundle que SOLO
 * esa pantalla puede reproducir: canal, tema, layout, playlist, fuente de
 * vídeo, programación activa y emergencia. Sin secretos (nunca streamKey,
 * tokenHash ni datos administrativos).
 *
 * Determinista: `version` es un hash estable del contenido efectivo → el
 * player usa ETag/If-None-Match y evita refrescos innecesarios.
 */
import { createHash } from "crypto"
import { db } from "@/lib/db"
import { getLicenseSystemState } from "@/lib/licensing"
import { resolveThemeById } from "@/lib/themes"
import { inPromoWindow, getTimeParts } from "@/lib/timezone"
import { PLAYBACK_TOKEN_TTL_MS, signPlaybackToken } from "./playback-token"
import type { PublicSettings } from "@/lib/types"
import { resolveEffectiveConfig, resolveSchedule, applyScheduleToConfig, resolveEmergency } from "./resolve"
import { toPublicSettings } from "./settings"
import type {
  ConfigSource,
  EffectiveConfig,
  EmergencyDTO,
  EmergencyInput,
  LayoutDTO,
  PlaylistDTO,
  ScheduleRuleInput,
  ScreenBundle,
  StreamSourcePublic,
} from "./types"

export interface BuildBundleOptions {
  screenId: string
  /** Preview del admin: incluye layouts/playlists en borrador. */
  preview?: boolean
  now?: Date
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    const v = JSON.parse(raw)
    return (v ?? fallback) as T
  } catch {
    return fallback
  }
}

/** JSON con claves ordenadas: hash estable independiente del orden de inserción. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`
}

function hashBundle(payload: unknown): string {
  return createHash("sha256").update(stableStringify(payload)).digest("hex").slice(0, 24)
}

function mediaUrl(storageKey: string | null | undefined): string | null {
  if (!storageKey) return null
  return `/api/files/${storageKey.split("/").map(encodeURIComponent).join("/")}`
}

/**
 * Descriptor ESTABLE de la fuente de vídeo para el hash del bundle: cambia solo
 * cuando cambia lo que la TV reproduce (fuente, fallbacks, reconexión). El token
 * de reproducción y su vencimiento quedan FUERA: si entrasen en el hash, cada
 * emisión de token cambiaría la versión y el player nunca podría usar
 * If-None-Match/304 (refrescos innecesarios de la publicación completa).
 */
export function streamForHash(stream: StreamSourcePublic | null): unknown {
  if (!stream) return null
  return {
    id: stream.id,
    type: stream.type,
    playbackPath: stream.playbackUrl ? stream.playbackUrl.split("?")[0] : null,
    hlsUrl: stream.hlsUrl,
    fallbackType: stream.fallbackType,
    fallbackMessage: stream.fallbackMessage,
    fallbackImageUrl: stream.fallbackImageUrl,
    fallbackVideoUrl: stream.fallbackVideoUrl,
    reconnectPolicy: stream.reconnectPolicy,
    maxReconnectMs: stream.maxReconnectMs,
  }
}

export async function buildScreenBundle({ screenId, preview = false, now = new Date() }: BuildBundleOptions): Promise<ScreenBundle | null> {
  const screen = await db.screen.findUnique({
    where: { id: screenId },
    include: { group: true, channel: true },
  })
  if (!screen) return null

  const settings = await db.settings.findUnique({ where: { id: "main" } })
  const publicBase = toPublicSettings(settings)
  const channel = screen.channel && screen.channel.active ? screen.channel : null

  // ---- Precedencia: defaults < canal < pantalla ----
  const defaults: ConfigSource = {
    themeId: settings?.activeThemeId ?? "default",
    layoutId: null,
    playlistId: null,
    streamSourceId: null,
    volume: publicBase.audioVolume,
    muted: publicBase.audioMuted,
    tickerEnabled: publicBase.tickerEnabled,
    timezone: publicBase.timezone,
    orientation: screen.orientation,
    settings: null,
  }
  const channelSource: ConfigSource | null = channel
    ? {
        themeId: channel.themeId,
        layoutId: channel.layoutId,
        playlistId: channel.playlistId,
        streamSourceId: channel.streamSourceId,
        volume: channel.volume,
        muted: channel.muted,
        tickerEnabled: channel.tickerEnabled,
        timezone: channel.timezone,
        settings: parseJson<Record<string, unknown> | null>(channel.settingsJson, null),
      }
    : null
  const screenSource: ConfigSource = {
    themeId: screen.themeId,
    layoutId: screen.layoutId,
    playlistId: screen.playlistId,
    streamSourceId: screen.streamSourceId,
    volume: screen.volume,
    muted: screen.muted,
    tickerEnabled: null,
    timezone: null,
    orientation: screen.orientation,
    settings: parseJson<Record<string, unknown> | null>(screen.overridesJson, null),
  }

  const baseConfig = resolveEffectiveConfig({ defaults, channel: channelSource, screen: screenSource })
  const reasons: string[] = [
    channel ? `canal asignado: ${channel.slug}` : "sin canal asignado (defaults globales)",
  ]

  // ---- Programación ----
  const ruleRows = await db.scheduleRule.findMany({
    where: { enabled: true, kind: { in: ["content", "emergency"] } },
    orderBy: [{ priority: "desc" }],
  })
  const rules: ScheduleRuleInput[] = ruleRows.map((r) => ({
    id: r.id,
    name: r.name,
    enabled: r.enabled,
    targetType: r.targetType,
    screenId: r.screenId,
    groupId: r.groupId,
    channelId: r.channelId,
    weekdays: r.weekdays,
    startDate: r.startDate,
    endDate: r.endDate,
    startTime: r.startTime,
    endTime: r.endTime,
    timezone: r.timezone,
    priority: r.priority,
    kind: r.kind,
    playlistId: r.playlistId,
    layoutId: r.layoutId,
    themeId: r.themeId,
    message: r.message,
  }))
  const decision = resolveSchedule(rules, {
    now,
    screenId: screen.id,
    groupId: screen.groupId,
    channelId: screen.channelId,
    defaultTimezone: baseConfig.timezone,
  })
  const { config: scheduledConfig, applied } = applyScheduleToConfig(baseConfig, decision)
  const effective: EffectiveConfig = scheduledConfig
  if (decision) {
    reasons.push(`programación activa: «${decision.rule.name}» (${decision.reason})`)
    for (const a of applied) reasons.push(`  ${a.field}: ${a.from} → ${a.to} (programación)`)
  }
  for (const [k, v] of Object.entries(effective.precedence)) {
    if (v === "screen" && k !== "orientation") reasons.push(`${k} definido por override de pantalla`)
    else if (v === "channel") reasons.push(`${k} heredado del canal`)
  }

  // ---- Emergencia (overlay, no sustituye la configuración) ----
  const emergencyRows = await db.emergencyMessage.findMany({ where: { active: true } })
  const emergencyInput: EmergencyInput[] = emergencyRows.map((m) => ({
    id: m.id,
    scopeType: m.scopeType,
    scopeId: m.scopeId,
    message: m.message,
    mediaAssetId: m.mediaAssetId,
    priority: m.priority,
    startsAt: m.startsAt,
    expiresAt: m.expiresAt,
    active: m.active,
    createdAt: m.createdAt,
  }))
  const emergencyWinner = resolveEmergency(emergencyInput, {
    now,
    screenId: screen.id,
    groupId: screen.groupId,
  })
  let emergency: EmergencyDTO | null = null
  if (emergencyWinner) {
    let mediaUrlValue: string | null = null
    if (emergencyWinner.mediaAssetId) {
      const asset = await db.mediaAsset.findUnique({
        where: { id: emergencyWinner.mediaAssetId },
        select: { storageKey: true, status: true },
      })
      if (asset && asset.status === "ready") mediaUrlValue = mediaUrl(asset.storageKey)
    }
    emergency = {
      id: emergencyWinner.id,
      message: emergencyWinner.message,
      mediaUrl: mediaUrlValue,
      priority: emergencyWinner.priority,
      expiresAt: new Date(emergencyWinner.expiresAt).toISOString(),
    }
    reasons.push(`emergencia activa: alcance ${emergencyWinner.scopeType} (prioridad ${emergencyWinner.priority})`)
  }

  // ---- Tema, layout, playlist y fuente de vídeo EFECTIVOS ----
  const [theme, layoutRow, playlistRow, streamRow] = await Promise.all([
    resolveThemeById(effective.themeId),
    effective.layoutId
      ? db.layout.findUnique({ where: { id: effective.layoutId }, include: { zones: { orderBy: [{ zIndex: "asc" }, { order: "asc" }] } } })
      : Promise.resolve(null),
    effective.playlistId
      ? db.playlist.findUnique({
          where: { id: effective.playlistId },
          include: {
            items: {
              where: { enabled: true },
              orderBy: [{ orderIndex: "asc" }],
              include: { mediaAsset: { select: { id: true, storageKey: true, mimeType: true, status: true } } },
            },
          },
        })
      : Promise.resolve(null),
    effective.streamSourceId
      ? db.streamSource.findUnique({ where: { id: effective.streamSourceId }, include: { fileMedia: true } })
      : Promise.resolve(null),
  ])

  let layout: LayoutDTO | null = null
  if (layoutRow && (preview || layoutRow.status === "published")) {
    layout = {
      id: layoutRow.id,
      name: layoutRow.name,
      aspectRatio: layoutRow.aspectRatio,
      canvasWidth: layoutRow.canvasWidth,
      canvasHeight: layoutRow.canvasHeight,
      background: layoutRow.background,
      status: layoutRow.status,
      version: layoutRow.version,
      zones: layoutRow.zones.map((z) => ({
        id: z.id,
        name: z.name,
        x: z.x,
        y: z.y,
        width: z.width,
        height: z.height,
        zIndex: z.zIndex,
        widgetType: z.widgetType,
        config: parseJson<Record<string, unknown>>(z.configJson, {}),
        fit: z.fit,
        opacity: z.opacity,
        visible: z.visible,
      })),
    }
  } else if (layoutRow) {
    reasons.push(`layout «${layoutRow.name}» está en ${layoutRow.status}: no se publica hasta publicarlo`)
  }

  let playlist: PlaylistDTO | null = null
  const assets: { url: string; kind: string }[] = []
  if (playlistRow && playlistRow.active) {
    const items = playlistRow.items
      .filter((i) => {
        if (i.validFrom && now < i.validFrom) return false
        if (i.validUntil && now > i.validUntil) return false
        if (i.kind === "media" && (!i.mediaAsset || i.mediaAsset.status !== "ready")) return false
        return true
      })
      .map((i) => {
        const url = mediaUrl(i.mediaAsset?.storageKey)
        if (url) assets.push({ url, kind: i.mediaAsset?.mimeType?.startsWith("video/") ? "video" : "image" })
        return {
          id: i.id,
          kind: i.kind,
          mediaAssetId: i.mediaAssetId,
          mediaUrl: url,
          mimeType: i.mediaAsset?.mimeType ?? null,
          streamSourceId: i.streamSourceId,
          widgetType: i.widgetType,
          config: parseJson<Record<string, unknown>>(i.configJson, {}),
          orderIndex: i.orderIndex,
          durationMs: i.durationMs,
          transition: i.transition,
          fit: i.fit,
          enabled: i.enabled,
        }
      })
    playlist = {
      id: playlistRow.id,
      name: playlistRow.name,
      loopMode: playlistRow.loopMode,
      shuffle: playlistRow.shuffle,
      version: playlistRow.version,
      items,
    }
  }

  let stream: StreamSourcePublic | null = null
  if (streamRow && streamRow.active) {
    const isLocal = streamRow.type === "rtmp_local" && !!streamRow.streamKey
    const tokenExpiresAt = isLocal ? Date.now() + PLAYBACK_TOKEN_TTL_MS : null
    stream = {
      id: streamRow.id,
      name: streamRow.name,
      type: streamRow.type,
      // URL de reproducción same-origin: la clave RTMP NUNCA viaja al cliente.
      playbackUrl: isLocal
        ? `/api/stream/source/${streamRow.id}/live.flv?t=${signPlaybackToken(streamRow.id, screen.id)}`
        : null,
      tokenExpiresAt,
      hlsUrl: streamRow.type === "mp4" && streamRow.fileMedia ? mediaUrl(streamRow.fileMedia.storageKey) : streamRow.hlsUrl,
      fallbackType: streamRow.fallbackType,
      fallbackMessage: streamRow.fallbackMessage,
      fallbackImageUrl: streamRow.fallbackImageUrl,
      fallbackVideoUrl: streamRow.fallbackVideoUrl,
      reconnectPolicy: streamRow.reconnectPolicy,
      maxReconnectMs: streamRow.maxReconnectMs,
    }
    if (stream.playbackUrl) assets.push({ url: stream.playbackUrl, kind: "stream" })
    if (stream.fallbackImageUrl) assets.push({ url: stream.fallbackImageUrl, kind: "image" })
    if (stream.fallbackVideoUrl) assets.push({ url: stream.fallbackVideoUrl, kind: "video" })
  }

  // Assets declarados por el layout (imágenes/vídeos de zonas)
  for (const z of layout?.zones ?? []) {
    const cfg = z.config as Record<string, unknown>
    for (const key of ["imageUrl", "videoUrl"]) {
      const v = cfg[key]
      if (typeof v === "string" && v.startsWith("/")) assets.push({ url: v, kind: key === "imageUrl" ? "image" : "video" })
    }
  }

  // ---- Contenido global (promos/platos/horarios/redes/ticker) ----
  const [promotions, dishes, schedules, socials, ticker] = await Promise.all([
    db.promotion.findMany({ where: { active: true }, orderBy: [{ order: "asc" }] }),
    db.dish.findMany({ where: { active: true }, orderBy: [{ order: "asc" }] }),
    db.schedule.findMany({ where: { active: true }, orderBy: [{ order: "asc" }] }),
    db.socialLink.findMany({ where: { active: true }, orderBy: [{ order: "asc" }] }),
    db.tickerMessage.findMany({ where: { active: true }, orderBy: [{ order: "asc" }] }),
  ])
  const timeParts = getTimeParts(now, effective.timezone)
  const promotionsVisible = promotions.filter((p) =>
    inPromoWindow(timeParts, now, {
      startDate: p.startDate?.toISOString() ?? null,
      endDate: p.endDate?.toISOString() ?? null,
      startTime: p.startTime,
      endTime: p.endTime,
    })
  )

  const licenseState = await getLicenseSystemState().catch(() => null)

  // Overrides de presentación (validados en escritura) sobre la base pública
  const publicSettings: PublicSettings = { ...publicBase, ...(effective.settings as Partial<PublicSettings>) }
  publicSettings.audioVolume = effective.volume
  publicSettings.audioMuted = effective.muted
  publicSettings.tickerEnabled = effective.tickerEnabled
  publicSettings.timezone = effective.timezone

  const payloadForHash = {
    screen: {
      id: screen.id,
      code: screen.code,
      name: screen.name,
      location: screen.location,
      orientation: effective.orientation,
      resolution: screen.resolution,
      groupId: screen.groupId,
      channelId: screen.channelId,
    },
    channel: channel ? { id: channel.id, slug: channel.slug, name: channel.name } : null,
    effective,
    theme: { id: theme.id, version: theme.version },
    layout,
    playlist,
    stream: streamForHash(stream),
    schedule: decision ? { id: decision.rule.id, name: decision.rule.name, reason: decision.reason } : null,
    emergency,
    content: {
      promotions: promotionsVisible.map((p) => ({ id: p.id, updatedAt: p.updatedAt.toISOString() })),
      dishes: dishes.map((d) => ({ id: d.id, updatedAt: d.updatedAt.toISOString() })),
      schedules: schedules.map((s) => ({ id: s.id, updatedAt: s.updatedAt.toISOString() })),
      socials: socials.map((s) => ({ id: s.id, updatedAt: s.updatedAt.toISOString() })),
      ticker: ticker.map((t) => ({ id: t.id, updatedAt: t.updatedAt.toISOString() })),
    },
    license: {
      status: licenseState?.status ?? "trial",
      watermark: licenseState?.features.watermark ?? true,
      watermarkLines: licenseState?.features.watermarkLines ?? null,
    },
    settings: publicSettings,
  }

  return {
    version: hashBundle(payloadForHash),
    screen: payloadForHash.screen,
    channel: payloadForHash.channel,
    effective,
    theme,
    layout,
    playlist,
    stream,
    schedule: { active: payloadForHash.schedule },
    emergency,
    content: {
      promotions: promotionsVisible.map((p) => ({ ...p, startDate: p.startDate?.toISOString() ?? null, endDate: p.endDate?.toISOString() ?? null })),
      dishes: dishes.map((d) => ({ ...d, date: d.date?.toISOString() ?? null })),
      schedules,
      socials,
      ticker,
    },
    settings: publicSettings,
    license: payloadForHash.license,
    assets,
    reasons,
    serverTime: new Date().toISOString(),
  }
}
