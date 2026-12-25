/**
 * ViewLBA — Autorización de la fuente de vídeo de UNA pantalla.
 *
 * El token firmado de reproducción identifica (fuente + pantalla), pero por sí
 * solo NO demuestra que la pantalla siga teniendo derecho a esa fuente: si se
 * revoca el pairing o se reasigna la fuente, un token aún vigente no debe
 * servir. Este módulo resuelve la fuente EFECTIVA de la pantalla
 * (override de pantalla > canal) validando a la vez que la pantalla esté
 * activa y emparejada.
 */
import type { PrismaClient } from "@prisma/client"
import { db as defaultDb } from "@/lib/db"
import { PLAYBACK_TOKEN_TTL_MS, signPlaybackToken } from "./playback-token"

let db: PrismaClient = defaultDb

/** @internal Solo tests: fija un cliente Prisma concreto (DB temporal). */
export function __setStreamAuthDbForTests(client: PrismaClient | null): void {
  db = client ?? defaultDb
}

export interface ScreenStreamAccess {
  sourceId: string
  playbackUrl: string
  tokenExpiresAt: number
}

function playbackUrlFor(sourceId: string, screenId: string, token: string): string {
  return `/api/stream/source/${sourceId}/live.flv?t=${token}`
}

/**
 * Devuelve el acceso de streaming de la pantalla, o null si la pantalla no
 * existe, está desactivada, perdió el pairing o no tiene una fuente RTMP local
 * activa asignada.
 */
export async function resolveScreenStream(screenId: string): Promise<ScreenStreamAccess | null> {
  const screen = await db.screen.findUnique({
    where: { id: screenId },
    select: {
      active: true,
      tokenHash: true,
      streamSourceId: true,
      channel: { select: { active: true, streamSourceId: true } },
    },
  })
  if (!screen || !screen.active || !screen.tokenHash) return null
  const sourceId = screen.streamSourceId ?? (screen.channel?.active ? screen.channel.streamSourceId : null)
  if (!sourceId) return null

  const source = await db.streamSource.findUnique({
    where: { id: sourceId },
    select: { active: true, type: true, streamKey: true },
  })
  if (!source || !source.active || source.type !== "rtmp_local" || !source.streamKey) return null

  return {
    sourceId,
    playbackUrl: playbackUrlFor(sourceId, screenId, signPlaybackToken(sourceId, screenId)),
    tokenExpiresAt: Date.now() + PLAYBACK_TOKEN_TTL_MS,
  }
}

/** ¿La pantalla puede reproducir AHORA MISMO esta fuente concreta? */
export async function isScreenAuthorizedForSource(screenId: string, sourceId: string): Promise<boolean> {
  const access = await resolveScreenStream(screenId)
  return access?.sourceId === sourceId
}
