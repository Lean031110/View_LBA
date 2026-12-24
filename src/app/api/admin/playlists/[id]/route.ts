
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { playlistUpdate } from "@/lib/signage/validate"
import { readJson, screenCodesForPlaylist } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const item = await db.playlist.findUnique({
    where: { id },
    include: {
      items: {
        orderBy: { orderIndex: "asc" },
        include: { mediaAsset: true, streamSource: { select: { id: true, name: true, type: true, active: true } } },
      },
      channels: { select: { id: true, name: true, slug: true } },
      screens: { select: { id: true, code: true, name: true } },
    },
  })
  if (!item) return NextResponse.json({ error: "Playlist no encontrada" }, { status: 404 })
  return NextResponse.json({
    item: {
      ...item,
      items: item.items.map((i) => ({
        ...i,
        config: JSON.parse(i.configJson || "{}"),
        mediaAsset: i.mediaAsset
          ? {
              ...i.mediaAsset,
              url: `/api/files/${i.mediaAsset.storageKey.split("/").map(encodeURIComponent).join("/")}`,
              tagsJson: undefined,
            }
          : null,
        streamSource: i.streamSource ? { ...i.streamSource } : null,
      })),
    },
  })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const v = validateData(playlistUpdate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  if (Object.keys(v.data).length === 0) return NextResponse.json({ error: "Sin cambios válidos" }, { status: 400 })
  const item = await db.playlist.update({ where: { id }, data: { ...v.data, version: { increment: 1 } } as never }).catch(() => null)
  if (!item) return NextResponse.json({ error: "Playlist no encontrada" }, { status: 404 })
  await logAction(auth, "PLAYLIST_UPDATED", "playlists", item.name, { resource: "playlist", resourceId: id })
  await notifyScreensUpdate(await screenCodesForPlaylist(id), "playlist")
  return NextResponse.json({ item })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const playlist = await db.playlist.findUnique({
    where: { id },
    include: { _count: { select: { channels: true, screens: true, scheduleRules: true } } },
  })
  if (!playlist) return NextResponse.json({ error: "Playlist no encontrada" }, { status: 404 })
  const uses = playlist._count.channels + playlist._count.screens + playlist._count.scheduleRules
  const force = new URL(req.url).searchParams.get("force") === "1"
  if (uses > 0 && !force) {
    return NextResponse.json(
      { error: `La playlist se usa en ${uses} lugar(es). Quita las referencias o usa force=1.`, uses },
      { status: 409 }
    )
  }
  const codes = await screenCodesForPlaylist(id)
  await db.playlist.delete({ where: { id } })
  await logAction(auth, "PLAYLIST_DELETED", "playlists", playlist.name, { resource: "playlist", resourceId: id })
  await notifyScreensUpdate(codes, "playlist")
  return NextResponse.json({ ok: true })
}
