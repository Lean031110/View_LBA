/**
 * MULTIPANTALLA (v3.3) — Token de reproducción firmado.
 *
 * El token ata una URL de vídeo a UNA fuente y UNA pantalla. Una TV no puede
 * reutilizar el token de otra pantalla ni el de otra fuente, y la clave RTMP
 * nunca forma parte del token.
 */
import { describe, it, expect } from "bun:test"
import { signPlaybackToken, verifyPlaybackToken } from "../src/lib/signage/playback-token"

describe("playback token", () => {
  it("firma y verifica para la misma fuente", () => {
    const t = signPlaybackToken("src-1", "screen-1")
    const p = verifyPlaybackToken("src-1", t)
    expect(p?.screenId).toBe("screen-1")
  })
  it("rechaza el token en otra fuente", () => {
    const t = signPlaybackToken("src-1", "screen-1")
    expect(verifyPlaybackToken("src-2", t)).toBeNull()
  })
  it("rechaza tokens manipulados", () => {
    const t = signPlaybackToken("src-1", "screen-1")
    const [body, sig] = t.split(".")
    expect(verifyPlaybackToken("src-1", `${body}x.${sig}`)).toBeNull()
    expect(verifyPlaybackToken("src-1", `${body}.`)).toBeNull()
    expect(verifyPlaybackToken("src-1", "")).toBeNull()
    expect(verifyPlaybackToken("src-1", null)).toBeNull()
  })
  it("expira", () => {
    const t = signPlaybackToken("src-1", "screen-1", -1000)
    expect(verifyPlaybackToken("src-1", t)).toBeNull()
  })
  it("no contiene la clave RTMP", () => {
    const t = signPlaybackToken("src-1", "screen-1")
    expect(t).not.toContain("rtmp")
  })
})
