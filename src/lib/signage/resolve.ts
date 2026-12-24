/**
 * ViewLBA — Resolver de configuración efectiva y programación (PURO).
 *
 * Reglas (documentadas en docs/architecture/MULTISCREEN.md):
 *   1. Precedencia por campo: override de pantalla > canal asignado > default.
 *   2. Programación determinista: prioridad > especificidad > ventana más
 *      corta > inicio más reciente > id (orden estable).
 *   3. Emergencia: prioridad > creación más reciente > id.
 *
 * Este módulo NO toca la DB ni la red: es 100% testeable y es la ÚNICA fuente
 * de verdad de la precedencia (el panel y el player no la reimplementan).
 */
import { getTimeParts, hhmmToMinutes, inTimeWindow, safeTimezone } from "@/lib/timezone"
import type {
  ConfigKey,
  ConfigSource,
  EffectiveConfig,
  EmergencyInput,
  Precedence,
  ScheduleContext,
  ScheduleDecision,
  ScheduleRuleInput,
} from "./types"

// ---------------------------------------------------------------------------
// Configuración efectiva
// ---------------------------------------------------------------------------

function pick<T>(screen: T | null | undefined, channel: T | null | undefined, fallback: T): { value: T; source: Precedence } {
  if (screen !== null && screen !== undefined) return { value: screen, source: "screen" }
  if (channel !== null && channel !== undefined) return { value: channel, source: "channel" }
  return { value: fallback, source: "default" }
}

export interface ResolveConfigInput {
  defaults: ConfigSource
  channel?: ConfigSource | null
  screen?: ConfigSource | null
}

/**
 * Resuelve la configuración efectiva campo a campo. `settings` se mezcla por
 * CLAVE (un override de pantalla de `primaryColor` no borra el `fontScale`
 * heredado del canal).
 */
export function resolveEffectiveConfig({ defaults, channel, screen }: ResolveConfigInput): EffectiveConfig {
  const s = screen ?? {}
  const c = channel ?? {}
  const d = defaults
  const precedence = {} as Record<ConfigKey | "settings", Precedence>

  const theme = pick(s.themeId, c.themeId, d.themeId ?? "default")
  precedence.themeId = theme.source
  const layout = pick(s.layoutId, c.layoutId, d.layoutId ?? null)
  precedence.layoutId = layout.source
  const playlist = pick(s.playlistId, c.playlistId, d.playlistId ?? null)
  precedence.playlistId = playlist.source
  const stream = pick(s.streamSourceId, c.streamSourceId, d.streamSourceId ?? null)
  precedence.streamSourceId = stream.source
  const volume = pick(s.volume, c.volume, d.volume ?? 80)
  precedence.volume = volume.source
  const muted = pick(s.muted, c.muted, d.muted ?? true)
  precedence.muted = muted.source
  const ticker = pick(s.tickerEnabled, c.tickerEnabled, d.tickerEnabled ?? true)
  precedence.tickerEnabled = ticker.source
  const timezone = pick(s.timezone, c.timezone, d.timezone ?? "America/Havana")
  precedence.timezone = timezone.source
  const orientation = pick(s.orientation, c.orientation, d.orientation ?? "landscape")
  precedence.orientation = orientation.source

  // settings: merge por clave con la MISMA precedencia
  const settings: Record<string, unknown> = {}
  const applySettings = (src: Record<string, unknown> | null | undefined, source: Precedence) => {
    if (!src) return
    for (const [k, v] of Object.entries(src)) {
      if (v === undefined) continue
      settings[k] = v
      precedence.settings = precedence.settings && precedence.settings !== "default" ? precedence.settings : source
    }
  }
  applySettings(d.settings, "default")
  applySettings(c.settings, "channel")
  applySettings(s.settings, "screen")
  if (!precedence.settings) precedence.settings = "default"

  return {
    themeId: String(theme.value ?? "default"),
    layoutId: (layout.value as string | null) ?? null,
    playlistId: (playlist.value as string | null) ?? null,
    streamSourceId: (stream.value as string | null) ?? null,
    volume: clampNumber(volume.value, 0, 100, 80),
    muted: Boolean(muted.value),
    tickerEnabled: Boolean(ticker.value),
    timezone: safeTimezone(String(timezone.value ?? "")),
    orientation: String(orientation.value ?? "landscape"),
    settings,
    precedence,
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

// ---------------------------------------------------------------------------
// Programación
// ---------------------------------------------------------------------------

/** "0,1,2" | "1-5" | "*" → set de weekdays (0=domingo). */
export function parseWeekdays(spec: string | null | undefined): Set<number> {
  const out = new Set<number>()
  const raw = (spec ?? "").trim()
  if (!raw || raw === "*") {
    for (let i = 0; i <= 6; i++) out.add(i)
    return out
  }
  for (const part of raw.split(",")) {
    const token = part.trim()
    if (!token) continue
    const range = token.match(/^(\d)-(\d)$/)
    if (range) {
      let a = Number(range[1])
      const b = Number(range[2])
      if (a < 0 || a > 6 || b < 0 || b > 6) continue
      // rango envolvente (5-1 = viernes, sábado, domingo, lunes)
      for (let i = 0; i < 7; i++) {
        out.add(a)
        if (a === b) break
        a = (a + 1) % 7
      }
      continue
    }
    const n = Number(token)
    if (Number.isInteger(n) && n >= 0 && n <= 6) out.add(n)
  }
  return out
}

function isoDateInTimezone(value: Date | string | null, timezone: string): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return getTimeParts(date, timezone).isoDate
}

/**
 * ¿La regla está activa AHORA para esta pantalla?
 * Maneja ventanas que cruzan medianoche: si end <= start, la parte anterior a
 * `end` pertenece al día ANTERIOR para el filtro de día de la semana.
 */
export function matchesScheduleRule(rule: ScheduleRuleInput, ctx: ScheduleContext): boolean {
  if (!rule.enabled) return false
  if (rule.kind === "filler") return false // filler solo se usa cuando NO hay regla

  const targetOk =
    (rule.targetType === "all" && true) ||
    (rule.targetType === "screen" && !!rule.screenId && rule.screenId === ctx.screenId) ||
    (rule.targetType === "group" && !!rule.groupId && !!ctx.groupId && rule.groupId === ctx.groupId) ||
    (rule.targetType === "channel" && !!rule.channelId && !!ctx.channelId && rule.channelId === ctx.channelId)
  if (!targetOk) return false

  const tz = safeTimezone(rule.timezone || ctx.defaultTimezone)
  const nowParts = getTimeParts(ctx.now, tz)

  // Rango de fechas (comparado en la zona de la REGLA)
  const startIso = isoDateInTimezone(rule.startDate, tz)
  const endIso = isoDateInTimezone(rule.endDate, tz)
  if (startIso && nowParts.isoDate < startIso) return false
  if (endIso && nowParts.isoDate > endIso) return false

  const start = hhmmToMinutes(rule.startTime)
  const end = hhmmToMinutes(rule.endTime)
  const weekdays = parseWeekdays(rule.weekdays)

  // Sin ventana horaria: todo el día (los días se evalúan con el día actual)
  if (start === null || end === null) {
    return weekdays.has(nowParts.weekday)
  }

  const crossesMidnight = end <= start
  if (!crossesMidnight) {
    if (!inTimeWindow(nowParts.minutes, start, end)) return false
    return weekdays.has(nowParts.weekday)
  }

  // Ventana nocturna: 22:00 → 02:00
  if (nowParts.minutes >= start) {
    // tramo de la noche que empieza HOY
    return weekdays.has(nowParts.weekday)
  }
  if (nowParts.minutes < end) {
    // tramo de madrugada que pertenece al día ANTERIOR
    return weekdays.has((nowParts.weekday + 6) % 7)
  }
  return false
}

function specificity(rule: ScheduleRuleInput): number {
  switch (rule.targetType) {
    case "screen":
      return 4
    case "group":
      return 3
    case "channel":
      return 2
    default:
      return 1
  }
}

function windowLength(rule: ScheduleRuleInput): number {
  const start = hhmmToMinutes(rule.startTime)
  const end = hhmmToMinutes(rule.endTime)
  if (start === null || end === null) return 1440
  return end > start ? end - start : 1440 - start + end
}

/**
 * Devuelve la regla GANADORA (o null) de forma determinista, explicando por qué.
 * Orden: prioridad desc → especificidad desc → ventana más corta → inicio más
 * reciente → id asc (desempate estable).
 */
export function resolveSchedule(rules: ScheduleRuleInput[], ctx: ScheduleContext): ScheduleDecision | null {
  const matching = rules.filter((r) => matchesScheduleRule(r, ctx))
  if (matching.length === 0) return null

  const sorted = [...matching].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    if (specificity(b) !== specificity(a)) return specificity(b) - specificity(a)
    if (windowLength(a) !== windowLength(b)) return windowLength(a) - windowLength(b)
    const aStart = hhmmToMinutes(a.startTime) ?? 0
    const bStart = hhmmToMinutes(b.startTime) ?? 0
    if (bStart !== aStart) return bStart - aStart
    return a.id.localeCompare(b.id)
  })

  const winner = sorted[0]
  const reason = [
    `prioridad ${winner.priority}`,
    `alcance ${winner.targetType}`,
    winner.startTime && winner.endTime ? `ventana ${winner.startTime}-${winner.endTime}` : "todo el día",
  ].join(" · ")

  return { rule: winner, reason, candidates: sorted.map((r) => r.id) }
}

// ---------------------------------------------------------------------------
// Emergencia
// ---------------------------------------------------------------------------

export interface EmergencyContext {
  now: Date
  screenId: string
  groupId: string | null
}

/** ¿El mensaje de emergencia aplica a esta pantalla y está vigente? */
export function isEmergencyActive(msg: EmergencyInput, ctx: EmergencyContext): boolean {
  if (!msg.active) return false
  const starts = new Date(msg.startsAt).getTime()
  const expires = new Date(msg.expiresAt).getTime()
  const now = ctx.now.getTime()
  if (Number.isNaN(starts) || Number.isNaN(expires)) return false
  if (now < starts || now >= expires) return false
  if (msg.scopeType === "all") return true
  if (msg.scopeType === "screen") return !!msg.scopeId && msg.scopeId === ctx.screenId
  if (msg.scopeType === "group") return !!msg.scopeId && !!ctx.groupId && msg.scopeId === ctx.groupId
  return false
}

/** Emergencia ganadora (prioridad desc → creada más reciente → id). */
export function resolveEmergency(messages: EmergencyInput[], ctx: EmergencyContext): EmergencyInput | null {
  const active = messages.filter((m) => isEmergencyActive(m, ctx))
  if (active.length === 0) return null
  const sorted = [...active].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : 0
    const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : 0
    if (bCreated !== aCreated) return bCreated - aCreated
    return a.id.localeCompare(b.id)
  })
  return sorted[0]
}

// ---------------------------------------------------------------------------
// Aplicación de la programación sobre la configuración efectiva
// ---------------------------------------------------------------------------

/**
 * Aplica la regla ganadora a la configuración efectiva. Una regla SOLO puede
 * sustituir playlist/layout/theme (nunca volumen ni credenciales). Devuelve
 * también el origen de cada cambio para explicarlo en el panel.
 */
export function applyScheduleToConfig(
  config: EffectiveConfig,
  decision: ScheduleDecision | null
): { config: EffectiveConfig; applied: { field: string; from: string; to: string }[] } {
  if (!decision) return { config, applied: [] }
  const rule = decision.rule
  const next: EffectiveConfig = { ...config, precedence: { ...config.precedence } }
  const applied: { field: string; from: string; to: string }[] = []

  if (rule.playlistId) {
    applied.push({ field: "playlistId", from: String(config.playlistId ?? "none"), to: rule.playlistId })
    next.playlistId = rule.playlistId
    next.precedence.playlistId = "screen" // la programación tiene prioridad editorial
  }
  if (rule.layoutId) {
    applied.push({ field: "layoutId", from: String(config.layoutId ?? "none"), to: rule.layoutId })
    next.layoutId = rule.layoutId
    next.precedence.layoutId = "screen"
  }
  if (rule.themeId) {
    applied.push({ field: "themeId", from: config.themeId, to: rule.themeId })
    next.themeId = rule.themeId
    next.precedence.themeId = "screen"
  }
  return { config: next, applied }
}
