
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { playlistItemCreate } from "@/lib/signage/validate"
import { readJson, nextPlaylistOrder, screenCodesForPlaylist } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

/** POST /api/admin/playlists/[id]/items — añade un elemento al final. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const playlist = await db.playlist.findUnique({ where: { id } })
  if (!playlist) return NextResponse.json({ error: "Playlist no encontrada" }, { status: 404 })
  const v = validateData(playlistItemCreate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })

  // Verificar que los recursos referenciados existen (evita items huérfanos)
  if (v.data.mediaAssetId) {
    const asset = await db.mediaAsset.findUnique({ where: { id: v.data.mediaAssetId } })
    if (!asset || asset.status !== "ready") {
      return NextResponse.json({ error: "El medio no existe o no está listo" }, { status: 400 })
    }
  }
  if (v.data.streamSourceId) {
    const src = await db.streamSource.findUnique({ where: { id: v.data.streamSourceId } })
    if (!src) return NextResponse.json({ error: "La fuente de vídeo no existe" }, { status: 400 })
  }

  const orderIndex = v.data.orderIndex ?? (await nextPlaylistOrder(id))
  const { config, ...rest } = v.data
  const item = await db.playlistItem.create({
    data: {
      ...rest,
      playlistId: id,
      orderIndex,
      configJson: config ? JSON.stringify(config) : "{}",
      validFrom: v.data.validFrom ? new Date(v.data.validFrom) : null,
      validUntil: v.data.validUntil ? new Date(v.data.validUntil) : null,
    } as never,
  })
  await db.playlist.update({ where: { id }, data: { version: { increment: 1 } } })
  await logAction(auth, "PLAYLIST_ITEM_CREATED", "playlists", `${playlist.name}: ${item.kind}`, {
    resource: "playlist",
    resourceId: id,
  })
  await notifyScreensUpdate(await screenCodesForPlaylist(id), "playlist")
  return NextResponse.json({ item }, { status: 201 })
}

/** PUT /api/admin/playlists/[id]/items — reordena (array de ids en orden). */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const body = await readJson(req)
  const order = Array.isArray(body.order) ? body.order.map(String) : null
  if (!order || order.length === 0) return NextResponse.json({ error: "order debe ser un array de ids" }, { status: 400 })
  const existing = await db.playlistItem.findMany({ where: { playlistId: id }, select: { id: true } })
  const existingIds = new Set(existing.map((e) => e.id))
  if (order.some((x) => !existingIds.has(x))) {
    return NextResponse.json({ error: "order contiene ids que no pertenecen a la playlist" }, { status: 400 })
  }
  await db.$transaction(order.map((itemId, index) => db.playlistItem.update({ where: { id: itemId }, data: { orderIndex: index } })))
  await db.playlist.update({ where: { id }, data: { version: { increment: 1 } } })
  await logAction(auth, "PLAYLIST_REORDERED", "playlists", id, { resource: "playlist", resourceId: id })
  await notifyScreensUpdate(await screenCodesForPlaylist(id), "playlist")
  return NextResponse.json({ ok: true, order })
}
