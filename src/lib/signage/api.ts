/**
 * ViewLBA — Helpers de las rutas de administración de cartelería.
 *
 * Centraliza: lectura de body, normalización de ids opcionales y el envío de
 * eventos realtime DIRIGIDOS (solo las pantallas afectadas por un canal/grupo).
 */
import type { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { notifyScreensUpdate } from "@/lib/realtime"

export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  try {
    const v = await req.json()
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** "" | null | undefined → null ; string → string recortado */
export function optionalId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const s = String(value).trim()
  return s === "" ? null : s
}

export function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {}
  try {
    const v = JSON.parse(raw)
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Códigos de las pantallas ACTIVAS asignadas a un canal. */
export async function screenCodesForChannel(channelId: string): Promise<string[]> {
  const rows = await db.screen.findMany({ where: { channelId, active: true }, select: { code: true } })
  return rows.map((r) => r.code)
}

/** Códigos de las pantallas ACTIVAS de un grupo. */
export async function screenCodesForGroup(groupId: string): Promise<string[]> {
  const rows = await db.screen.findMany({ where: { groupId, active: true }, select: { code: true } })
  return rows.map((r) => r.code)
}

/** Códigos de TODAS las pantallas activas (cambios globales). */
export async function allActiveScreenCodes(): Promise<string[]> {
  const rows = await db.screen.findMany({ where: { active: true }, select: { code: true } })
  return rows.map((r) => r.code)
}

/** Avisa a las pantallas de un canal (si el canal cambió). */
export async function notifyChannelChanged(channelId: string | null | undefined, section: string): Promise<void> {
  if (!channelId) return
  await notifyScreensUpdate(await screenCodesForChannel(channelId), section)
}

export async function notifyGroupChanged(groupId: string | null | undefined, section: string): Promise<void> {
  if (!groupId) return
  await notifyScreensUpdate(await screenCodesForGroup(groupId), section)
}

export async function notifyScreenChanged(screenId: string, section: string): Promise<void> {
  const s = await db.screen.findUnique({ where: { id: screenId }, select: { code: true } })
  if (s) await notifyScreensUpdate([s.code], section)
}

/** Siguiente índice libre de una playlist (para append sin colisiones). */
export async function nextPlaylistOrder(playlistId: string): Promise<number> {
  const last = await db.playlistItem.findFirst({
    where: { playlistId },
    orderBy: { orderIndex: "desc" },
    select: { orderIndex: true },
  })
  return (last?.orderIndex ?? -1) + 1
}

/** Pantallas activas que usan una playlist (directamente o vía su canal). */
export async function screenCodesForPlaylist(playlistId: string): Promise<string[]> {
  const rows = await db.screen.findMany({
    where: {
      active: true,
      OR: [{ playlistId }, { channel: { playlistId } }],
    },
    select: { code: true },
  })
  return rows.map((r) => r.code)
}

/** Pantallas activas que usan un layout (directamente o vía su canal). */
export async function screenCodesForLayout(layoutId: string): Promise<string[]> {
  const rows = await db.screen.findMany({
    where: {
      active: true,
      OR: [{ layoutId }, { channel: { layoutId } }],
    },
    select: { code: true },
  })
  return rows.map((r) => r.code)
}

/** Pantallas activas que usan una fuente de vídeo. */
export async function screenCodesForStreamSource(sourceId: string): Promise<string[]> {
  const rows = await db.screen.findMany({
    where: {
      active: true,
      OR: [{ streamSourceId: sourceId }, { channel: { streamSourceId: sourceId } }],
    },
    select: { code: true },
  })
  return rows.map((r) => r.code)
}

/** Pantallas afectadas por una regla de programación. */
export async function screenCodesForRuleTarget(target: {
  targetType: string
  screenId?: string | null
  groupId?: string | null
  channelId?: string | null
}): Promise<string[]> {
  if (target.targetType === "screen" && target.screenId) {
    const s = await db.screen.findUnique({ where: { id: target.screenId }, select: { code: true } })
    return s ? [s.code] : []
  }
  if (target.targetType === "group" && target.groupId) return screenCodesForGroup(target.groupId)
  if (target.targetType === "channel" && target.channelId) return screenCodesForChannel(target.channelId)
  return allActiveScreenCodes()
}
