/**
 * MULTIPANTALLA (v3.3) — Validación de entradas del motor de cartelería.
 *
 * Garantiza que el admin NO pueda inyectar HTML/JS en widgets/layouts, ni
 * URLs peligrosas (javascript:, data:) en overrides o fuentes de vídeo.
 */
import { describe, it, expect } from "bun:test"
import {
  widgetConfigSchema,
  playlistItemCreate,
  layoutCreate,
  scheduleRuleCreate,
  streamSourceCreate,
  screenAssignment,
  channelCreate,
  emergencyCreate,
} from "../src/lib/signage/validate"

describe("widgetConfigSchema — layouts declarativos, sin código", () => {
  it("acepta configuración declarativa normal", () => {
    expect(widgetConfigSchema.safeParse({ text: "Hola", fontSize: 24, showDate: true }).success).toBe(true)
    expect(widgetConfigSchema.safeParse({ imageUrl: "/api/files/abc.png" }).success).toBe(true)
  })
  it("rechaza HTML/JS arbitrario", () => {
    expect(widgetConfigSchema.safeParse({ html: "<script>alert(1)</script>" }).success).toBe(false)
    expect(widgetConfigSchema.safeParse({ script: "alert(1)" }).success).toBe(false)
    expect(widgetConfigSchema.safeParse({ onClick: "x()" }).success).toBe(false)
  })
  it("rechaza URLs javascript: y data:", () => {
    expect(widgetConfigSchema.safeParse({ imageUrl: "javascript:alert(1)" }).success).toBe(false)
    expect(widgetConfigSchema.safeParse({ imageUrl: "data:text/html;base64,PHNjcmlwdD4=" }).success).toBe(false)
    expect(widgetConfigSchema.safeParse({ url: "https://ok.example/x" }).success).toBe(true)
  })
  it("rechaza tamaños fuera de rango", () => {
    expect(widgetConfigSchema.safeParse({ fontSize: 100000 }).success).toBe(false)
    expect(widgetConfigSchema.safeParse({ maxItems: 0 }).success).toBe(false)
  })
})

describe("playlistItemCreate — coherencia de tipo", () => {
  it("media requiere mediaAssetId", () => {
    expect(playlistItemCreate.safeParse({ kind: "media" }).success).toBe(false)
    expect(playlistItemCreate.safeParse({ kind: "media", mediaAssetId: "m1" }).success).toBe(true)
  })
  it("widget requiere widgetType permitido", () => {
    expect(playlistItemCreate.safeParse({ kind: "widget" }).success).toBe(false)
    expect(playlistItemCreate.safeParse({ kind: "widget", widgetType: "clock" }).success).toBe(true)
    expect(playlistItemCreate.safeParse({ kind: "widget", widgetType: "iframe" }).success).toBe(false)
  })
  it("message requiere texto", () => {
    expect(playlistItemCreate.safeParse({ kind: "message", config: {} }).success).toBe(false)
    expect(playlistItemCreate.safeParse({ kind: "message", config: { text: "Promo" } }).success).toBe(true)
  })
})

describe("layoutCreate — zonas normalizadas", () => {
  it("acepta un layout de dos zonas", () => {
    const r = layoutCreate.safeParse({
      name: "Dos columnas",
      zones: [
        { name: "Vídeo", x: 0, y: 0, width: 0.7, height: 1, widgetType: "live-stream" },
        { name: "Menú", x: 0.7, y: 0, width: 0.3, height: 1, widgetType: "menu" },
      ],
    })
    expect(r.success).toBe(true)
  })
  it("rechaza coordenadas fuera de 0..1", () => {
    expect(layoutCreate.safeParse({ name: "x", zones: [{ name: "z", x: -1, y: 0, width: 1, height: 1, widgetType: "clock" }] }).success).toBe(false)
  })
})

describe("scheduleRuleCreate", () => {
  it("exige destino coherente con el alcance", () => {
    expect(scheduleRuleCreate.safeParse({ name: "r", targetType: "screen" }).success).toBe(false)
    expect(scheduleRuleCreate.safeParse({ name: "r", targetType: "screen", screenId: "s1" }).success).toBe(true)
  })
  it("exige startTime y endTime juntos", () => {
    expect(scheduleRuleCreate.safeParse({ name: "r", targetType: "all", startTime: "10:00" }).success).toBe(false)
    expect(scheduleRuleCreate.safeParse({ name: "r", targetType: "all", startTime: "10:00", endTime: "12:00" }).success).toBe(true)
  })
  it("valida días y horas", () => {
    expect(scheduleRuleCreate.safeParse({ name: "r", targetType: "all", weekdays: "1-5" }).success).toBe(true)
    expect(scheduleRuleCreate.safeParse({ name: "r", targetType: "all", weekdays: "9" }).success).toBe(false)
    expect(scheduleRuleCreate.safeParse({ name: "r", targetType: "all", startTime: "25:00", endTime: "26:00" }).success).toBe(false)
  })
  it("rechaza rangos de fecha invertidos", () => {
    const r = scheduleRuleCreate.safeParse({
      name: "r",
      targetType: "all",
      startDate: "2026-12-31T00:00:00Z",
      endDate: "2026-12-01T00:00:00Z",
    })
    expect(r.success).toBe(false)
  })
})

describe("streamSourceCreate", () => {
  it("hls exige URL", () => {
    expect(streamSourceCreate.safeParse({ name: "s", type: "hls" }).success).toBe(false)
    expect(streamSourceCreate.safeParse({ name: "s", type: "hls", hlsUrl: "https://cdn/x.m3u8" }).success).toBe(true)
  })
  it("rtmp local no acepta app con caracteres raros", () => {
    expect(streamSourceCreate.safeParse({ name: "s", type: "rtmp_local", app: "../etc" }).success).toBe(false)
    expect(streamSourceCreate.safeParse({ name: "s", type: "rtmp_local", app: "cocina" }).success).toBe(true)
  })
})

describe("screenAssignment / channelCreate — overrides acotados", () => {
  it("acepta overrides de presentación permitidos", () => {
    expect(screenAssignment.safeParse({ overrides: { primaryColor: "#ff0000", tickerSpeed: 60 } }).success).toBe(true)
  })
  it("rechaza claves no permitidas (nada de secretos ni campos internos)", () => {
    expect(screenAssignment.safeParse({ overrides: { streamKey: "abc" } }).success).toBe(false)
    expect(screenAssignment.safeParse({ overrides: { tokenHash: "abc" } }).success).toBe(false)
  })
  it("rechaza colores inválidos y URLs javascript:", () => {
    expect(screenAssignment.safeParse({ overrides: { primaryColor: "red" } }).success).toBe(false)
    expect(screenAssignment.safeParse({ overrides: { logoUrl: "javascript:alert(1)" } }).success).toBe(false)
  })
  it("canal exige slug válido", () => {
    expect(channelCreate.safeParse({ name: "Cocina", slug: "Cocina Norte" }).success).toBe(false)
    expect(channelCreate.safeParse({ name: "Cocina", slug: "cocina-norte" }).success).toBe(true)
  })
})

describe("emergencyCreate", () => {
  it("exige duración o expiración", () => {
    expect(emergencyCreate.safeParse({ scopeType: "all", message: "Cierre" }).success).toBe(false)
    expect(emergencyCreate.safeParse({ scopeType: "all", message: "Cierre", durationMinutes: 10 }).success).toBe(true)
  })
  it("exige scopeId cuando el alcance no es global", () => {
    expect(emergencyCreate.safeParse({ scopeType: "screen", message: "x", durationMinutes: 5 }).success).toBe(false)
  })
})
