/**
 * TESTS — Estabilidad de la VERSIÓN del bundle (ETag) con fuente de vídeo.
 *
 * Regresión de la auditoría (§2.6): el hash del bundle incluía
 * `stream.playbackUrl`, que lleva un token firmado con vencimiento. Cada
 * petición emitía un token nuevo → la versión cambiaba → el player NUNCA podía
 * usar If-None-Match/304 y descargaba la publicación completa cada 10 s (con
 * el gasto de CPU/SQLite que eso supone en un servidor modesto).
 *
 * El token sigue viajando en el bundle (el player lo necesita), pero su
 * descriptor estable —`streamForHash`— no lo incluye.
 */
import { describe, it, expect } from "bun:test"
import { streamForHash } from "@/lib/signage/bundle"
import type { StreamSourcePublic } from "@/lib/signage/types"

function source(overrides: Partial<StreamSourcePublic> = {}): StreamSourcePublic {
  return {
    id: "src-1",
    name: "OBS Salón",
    type: "rtmp_local",
    playbackUrl: "/api/stream/source/src-1/live.flv?t=token-abc",
    tokenExpiresAt: 1_000,
    hlsUrl: null,
    fallbackType: "message",
    fallbackMessage: "Sin señal",
    fallbackImageUrl: null,
    fallbackVideoUrl: null,
    reconnectPolicy: "exponential",
    maxReconnectMs: 30_000,
    ...overrides,
  }
}

describe("streamForHash", () => {
  it("es idéntico para dos tokens distintos de la misma fuente (ETag estable)", () => {
    const a = streamForHash(source({ playbackUrl: "/api/stream/source/src-1/live.flv?t=aaaa", tokenExpiresAt: 1 }))
    const b = streamForHash(source({ playbackUrl: "/api/stream/source/src-1/live.flv?t=bbbb", tokenExpiresAt: 99_999 }))
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })

  it("conserva la ruta de reproducción sin la query del token", () => {
    const descriptor = streamForHash(source()) as Record<string, unknown>
    expect(descriptor.playbackPath).toBe("/api/stream/source/src-1/live.flv")
    expect(JSON.stringify(descriptor)).not.toContain("token-abc")
  })

  it("cambia cuando cambia la fuente real", () => {
    const a = streamForHash(source())
    const b = streamForHash(source({ id: "src-2", playbackUrl: "/api/stream/source/src-2/live.flv?t=abc" }))
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b))
  })

  it("cambia cuando cambian los fallbacks o la reconexión (afecta a lo que se ve)", () => {
    const a = streamForHash(source())
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(streamForHash(source({ fallbackMessage: "Otro mensaje" }))))
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(streamForHash(source({ fallbackImageUrl: "/logo.png" }))))
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(streamForHash(source({ maxReconnectMs: 5_000 }))))
  })

  it("null para pantalla sin fuente", () => {
    expect(streamForHash(null)).toBeNull()
  })
})
