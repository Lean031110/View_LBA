/**
 * MULTIPANTALLA (v3.3) — Resolver de configuración efectiva y programación.
 *
 * Pruebas PURAS (sin DB ni red) de las reglas que garantizan el aislamiento
 * entre pantallas: precedencia por campo, programación determinista (incluida
 * la ventana nocturna y zonas horarias) y emergencia por alcance.
 */
import { describe, it, expect } from "bun:test"
import {
  resolveEffectiveConfig,
  resolveSchedule,
  matchesScheduleRule,
  resolveEmergency,
  isEmergencyActive,
  parseWeekdays,
  applyScheduleToConfig,
} from "../src/lib/signage/resolve"
import type { EmergencyInput, ScheduleRuleInput } from "../src/lib/signage/types"

const DEFAULTS = {
  themeId: "default",
  layoutId: null,
  playlistId: null,
  streamSourceId: null,
  volume: 80,
  muted: true,
  tickerEnabled: true,
  timezone: "America/Havana",
  orientation: "landscape",
  settings: { primaryColor: "#111111", fontScale: 1 },
}

describe("resolveEffectiveConfig — pantalla > canal > default", () => {
  it("sin canal ni overrides usa los defaults", () => {
    const c = resolveEffectiveConfig({ defaults: DEFAULTS })
    expect(c.themeId).toBe("default")
    expect(c.volume).toBe(80)
    expect(c.precedence.themeId).toBe("default")
    expect(c.precedence.volume).toBe("default")
  })

  it("hereda del canal cuando la pantalla no define el campo", () => {
    const c = resolveEffectiveConfig({
      defaults: DEFAULTS,
      channel: { themeId: "neon", playlistId: "pl-1", volume: 40 },
    })
    expect(c.themeId).toBe("neon")
    expect(c.playlistId).toBe("pl-1")
    expect(c.volume).toBe(40)
    expect(c.precedence.themeId).toBe("channel")
    expect(c.precedence.playlistId).toBe("channel")
    expect(c.precedence.layoutId).toBe("default")
  })

  it("el override de pantalla prevalece sobre el canal", () => {
    const c = resolveEffectiveConfig({
      defaults: DEFAULTS,
      channel: { themeId: "neon", layoutId: "lay-channel", volume: 40 },
      screen: { themeId: "tropical", volume: 15 },
    })
    expect(c.themeId).toBe("tropical")
    expect(c.volume).toBe(15)
    expect(c.layoutId).toBe("lay-channel")
    expect(c.precedence.themeId).toBe("screen")
    expect(c.precedence.volume).toBe("screen")
    expect(c.precedence.layoutId).toBe("channel")
  })

  it("dos pantallas con overrides distintos no comparten tema ni vídeo", () => {
    const a = resolveEffectiveConfig({
      defaults: DEFAULTS,
      channel: { themeId: "neon", streamSourceId: "src-A" },
      screen: { themeId: "elegante" },
    })
    const b = resolveEffectiveConfig({
      defaults: DEFAULTS,
      channel: { themeId: "neon", streamSourceId: "src-B" },
      screen: { themeId: "alto-contraste" },
    })
    expect(a.themeId).not.toBe(b.themeId)
    expect(a.streamSourceId).toBe("src-A")
    expect(b.streamSourceId).toBe("src-B")
  })

  it("los settings se mezclan por clave (el override no borra lo heredado)", () => {
    const c = resolveEffectiveConfig({
      defaults: DEFAULTS,
      channel: { settings: { primaryColor: "#222222", tickerSpeed: 90 } },
      screen: { settings: { primaryColor: "#333333" } },
    })
    expect(c.settings.primaryColor).toBe("#333333")
    expect(c.settings.tickerSpeed).toBe(90)
    expect(c.settings.fontScale).toBe(1)
  })

  it("clampea volumen y normaliza valores inválidos", () => {
    const c = resolveEffectiveConfig({ defaults: DEFAULTS, screen: { volume: 500 } })
    expect(c.volume).toBe(100)
  })
})

function rule(partial: Partial<ScheduleRuleInput>): ScheduleRuleInput {
  return {
    id: "r1",
    name: "regla",
    enabled: true,
    targetType: "all",
    screenId: null,
    groupId: null,
    channelId: null,
    weekdays: "*",
    startDate: null,
    endDate: null,
    startTime: null,
    endTime: null,
    timezone: "America/Havana",
    priority: 10,
    kind: "content",
    playlistId: null,
    layoutId: null,
    themeId: null,
    message: null,
    ...partial,
  }
}

const ctx = (now: Date, extra: Partial<{ screenId: string; groupId: string | null; channelId: string | null }> = {}) => ({
  now,
  screenId: extra.screenId ?? "s1",
  groupId: extra.groupId ?? "g1",
  channelId: extra.channelId ?? "c1",
  defaultTimezone: "America/Havana",
})

describe("parseWeekdays", () => {
  it("interpreta rangos y listas", () => {
    expect([...parseWeekdays("1-5")].sort()).toEqual([1, 2, 3, 4, 5])
    expect([...parseWeekdays("0,6")].sort()).toEqual([0, 6])
    expect(parseWeekdays("*").size).toBe(7)
    expect([...parseWeekdays("5-1")].sort()).toEqual([0, 1, 5, 6])
  })
})

describe("programación — prioridad, especificidad y ventanas", () => {
  const at = (iso: string) => new Date(iso)

  it("gana la prioridad más alta", () => {
    const rules = [
      rule({ id: "baja", priority: 5, playlistId: "p-baja" }),
      rule({ id: "alta", priority: 50, playlistId: "p-alta" }),
    ]
    const d = resolveSchedule(rules, ctx(at("2026-12-24T15:00:00Z")))
    expect(d?.rule.id).toBe("alta")
    expect(d?.candidates).toEqual(["alta", "baja"])
  })

  it("a igual prioridad gana el alcance más específico", () => {
    const rules = [
      rule({ id: "all", targetType: "all", priority: 10 }),
      rule({ id: "canal", targetType: "channel", channelId: "c1", priority: 10 }),
      rule({ id: "grupo", targetType: "group", groupId: "g1", priority: 10 }),
      rule({ id: "pantalla", targetType: "screen", screenId: "s1", priority: 10 }),
    ]
    const d = resolveSchedule(rules, ctx(at("2026-12-24T15:00:00Z")))
    expect(d?.rule.id).toBe("pantalla")
  })

  it("un cambio de canal no activa reglas de OTRA pantalla", () => {
    const rules = [rule({ id: "otra", targetType: "screen", screenId: "s2", priority: 99 })]
    expect(resolveSchedule(rules, ctx(at("2026-12-24T15:00:00Z")))).toBeNull()
  })

  it("respeta el día de la semana en la zona de la regla", () => {
    const jueves = rule({ id: "jueves", weekdays: "4", startTime: "09:00", endTime: "12:00" })
    const lunes = rule({ id: "lunes", weekdays: "1", startTime: "09:00", endTime: "12:00" })
    expect(matchesScheduleRule(jueves, ctx(at("2026-12-24T15:00:00Z")))).toBe(true)
    expect(matchesScheduleRule(lunes, ctx(at("2026-12-24T15:00:00Z")))).toBe(false)
  })

  it("maneja ventanas que cruzan medianoche (22:00→02:00)", () => {
    const nocturna = rule({ id: "noche", weekdays: "4", startTime: "22:00", endTime: "02:00" })
    expect(matchesScheduleRule(nocturna, ctx(at("2026-12-25T04:00:00Z")))).toBe(true)
    expect(matchesScheduleRule(nocturna, ctx(at("2026-12-25T06:00:00Z")))).toBe(true)
    expect(matchesScheduleRule(nocturna, ctx(at("2026-12-25T08:00:00Z")))).toBe(false)
  })

  it("un hueco sin reglas devuelve null", () => {
    const rules = [rule({ id: "finde", weekdays: "6,0" })]
    expect(resolveSchedule(rules, ctx(at("2026-12-24T15:00:00Z")))).toBeNull()
  })

  it("las reglas de tipo filler nunca ganan por sí solas", () => {
    const rules = [rule({ id: "filler", kind: "filler", priority: 999 })]
    expect(resolveSchedule(rules, ctx(at("2026-12-24T15:00:00Z")))).toBeNull()
  })

  it("las reglas deshabilitadas se ignoran", () => {
    const rules = [rule({ id: "off", enabled: false, priority: 999 })]
    expect(resolveSchedule(rules, ctx(at("2026-12-24T15:00:00Z")))).toBeNull()
  })

  it("la programación sustituye playlist/layout/tema pero NO el volumen", () => {
    const base = resolveEffectiveConfig({ defaults: DEFAULTS, screen: { volume: 55 } })
    const d = resolveSchedule(
      [rule({ id: "promo", playlistId: "pl-navidad", themeId: "navidad", layoutId: "lay-1" })],
      ctx(at("2026-12-24T15:00:00Z"))
    )
    const { config, applied } = applyScheduleToConfig(base, d)
    expect(config.playlistId).toBe("pl-navidad")
    expect(config.themeId).toBe("navidad")
    expect(config.layoutId).toBe("lay-1")
    expect(config.volume).toBe(55)
    expect(applied.map((a) => a.field).sort()).toEqual(["layoutId", "playlistId", "themeId"])
  })
})

describe("emergencia — alcance y expiración", () => {
  const now = new Date("2026-12-24T15:00:00Z")
  const base: EmergencyInput = {
    id: "e1",
    scopeType: "screen",
    scopeId: "s1",
    message: "Cierre",
    mediaAssetId: null,
    priority: 100,
    startsAt: new Date("2026-12-24T14:00:00Z"),
    expiresAt: new Date("2026-12-24T16:00:00Z"),
    active: true,
  }

  it("solo aparece en la pantalla del alcance", () => {
    expect(isEmergencyActive(base, { now, screenId: "s1", groupId: "g1" })).toBe(true)
    expect(isEmergencyActive(base, { now, screenId: "s2", groupId: "g1" })).toBe(false)
  })

  it("un grupo alcanza a sus pantallas y no a otras", () => {
    const groupMsg = { ...base, scopeType: "group", scopeId: "g1" }
    expect(isEmergencyActive(groupMsg, { now, screenId: "s1", groupId: "g1" })).toBe(true)
    expect(isEmergencyActive(groupMsg, { now, screenId: "s9", groupId: "g2" })).toBe(false)
  })

  it("expira y se retira", () => {
    const expired = { ...base, expiresAt: new Date("2026-12-24T14:30:00Z") }
    expect(isEmergencyActive(expired, { now, screenId: "s1", groupId: "g1" })).toBe(false)
    expect(resolveEmergency([expired], { now, screenId: "s1", groupId: "g1" })).toBeNull()
  })

  it("gana la de mayor prioridad", () => {
    const low = { ...base, id: "low", priority: 10 }
    const high = { ...base, id: "high", priority: 200 }
    expect(resolveEmergency([low, high], { now, screenId: "s1", groupId: "g1" })?.id).toBe("high")
  })
})
