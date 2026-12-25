
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { playlistItemUpdate } from "@/lib/signage/validate"
import { readJson, screenCodesForPlaylist } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

/** PATCH /api/admin/playlists/[id]/items/[itemId] — edita un elemento. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string; itemId: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id, itemId } = await params
  const v = validateData(playlistItemUpdate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const { config, ...rest } = v.data
  const data: Record<string, unknown> = { ...rest }
  if (config !== undefined) data.configJson = JSON.stringify(config)
  if (v.data.validFrom !== undefined) data.validFrom = v.data.validFrom ? new Date(v.data.validFrom) : null
  if (v.data.validUntil !== undefined) data.validUntil = v.data.validUntil ? new Date(v.data.validUntil) : null
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "Sin cambios válidos" }, { status: 400 })
  const item = await db.playlistItem.update({ where: { id: itemId }, data: data as never }).catch(() => null)
  if (!item || item.playlistId !== id) return NextResponse.json({ error: "Elemento no encontrado" }, { status: 404 })
  await db.playlist.update({ where: { id }, data: { version: { increment: 1 } } })
  await logAction(auth, "PLAYLIST_ITEM_UPDATED", "playlists", itemId, { resource: "playlist", resourceId: id })
  await notifyScreensUpdate(await screenCodesForPlaylist(id), "playlist")
  return NextResponse.json({ item })
}

/** DELETE /api/admin/playlists/[id]/items/[itemId] */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string; itemId: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id, itemId } = await params
  const item = await db.playlistItem.findUnique({ where: { id: itemId } })
  if (!item || item.playlistId !== id) return NextResponse.json({ error: "Elemento no encontrado" }, { status: 404 })
  await db.playlistItem.delete({ where: { id: itemId } })
  await db.playlist.update({ where: { id }, data: { version: { increment: 1 } } })
  await logAction(auth, "PLAYLIST_ITEM_DELETED", "playlists", itemId, { resource: "playlist", resourceId: id })
  await notifyScreensUpdate(await screenCodesForPlaylist(id), "playlist")
  return NextResponse.json({ ok: true })
}
