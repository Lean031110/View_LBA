/**
 * ViewLBA — Token de reproducción firmado (HMAC-SHA256).
 *
 * El bundle de una pantalla incluye una URL de reproducción con este token:
 *   /api/stream/source/<sourceId>/live.flv?t=<token>
 * El proxy valida el token (fuente + pantalla + expiración) sin exponer nunca
 * la clave RTMP. Una TV no puede reutilizar el token de otra pantalla.
 */
import { createHmac, timingSafeEqual } from "crypto"
import { getEnv } from "@/lib/env"

/** Vigencia del token de reproducción (6 h). */
export const PLAYBACK_TOKEN_TTL_MS = 6 * 60 * 60 * 1000

function secret(): string {
  return getEnv().AUTH_SECRET
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url")
}

export function signPlaybackToken(sourceId: string, screenId: string, ttlMs = PLAYBACK_TOKEN_TTL_MS): string {
  const exp = Date.now() + ttlMs
  const body = b64url(`${sourceId}.${screenId}.${exp}`)
  const sig = createHmac("sha256", secret()).update(body).digest("base64url")
  return `${body}.${sig}`
}

export interface PlaybackTokenPayload {
  sourceId: string
  screenId: string
  exp: number
}

export function verifyPlaybackToken(sourceId: string, token: string | null | undefined): PlaybackTokenPayload | null {
  if (!token) return null
  const [body, sig] = token.split(".")
  if (!body || !sig) return null
  const expected = createHmac("sha256", secret()).update(body).digest("base64url")
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const [sid, screenId, exp] = Buffer.from(body, "base64url").toString().split(".")
    if (sid !== sourceId) return null
    const expMs = Number(exp)
    if (!Number.isFinite(expMs) || expMs < Date.now()) return null
    return { sourceId: sid, screenId, exp: expMs }
  } catch {
    return null
  }
}
