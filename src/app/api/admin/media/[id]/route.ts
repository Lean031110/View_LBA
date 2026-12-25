
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { mediaUpdate } from "@/lib/signage/validate"
import { readJson } from "@/lib/signage/api"
import { rm } from "fs/promises"
import path from "path"
import { isInsideDir } from "@/lib/safe-path"
import { resolveMediaDir } from "@/lib/media"

/** PUT /api/admin/media/[id] — metadatos (nombre, carpeta, tags, favorito). */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const v = validateData(mediaUpdate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const data: Record<string, unknown> = { ...v.data }
  if (v.data.tags) data.tagsJson = JSON.stringify(v.data.tags)
  delete data.tags
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "Sin cambios válidos" }, { status: 400 })
  const item = await db.mediaAsset.update({ where: { id }, data: data as never }).catch(() => null)
  if (!item) return NextResponse.json({ error: "Medio no encontrado" }, { status: 404 })
  await logAction(auth, "MEDIA_UPDATED", "media", item.name, { resource: "media", resourceId: id })
  return NextResponse.json({ item })
}

/**
 * DELETE /api/admin/media/[id] — elimina un medio SOLO si no está referenciado.
 * Un medio en uso por playlist/programación/fuente/emergencia devuelve 409 con
 * la lista de referencias (nunca se rompe una reproducción en silencio).
 */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const asset = await db.mediaAsset.findUnique({
    where: { id },
    include: {
      playlistItems: { select: { id: true, playlist: { select: { name: true } } } },
      streamSources: { select: { id: true, name: true } },
      emergencyMessages: { select: { id: true } },
    },
  })
  if (!asset) return NextResponse.json({ error: "Medio no encontrado" }, { status: 404 })
  const refs = [
    ...asset.playlistItems.map((p) => `playlist:${p.playlist.name}`),
    ...asset.streamSources.map((s) => `fuente:${s.name}`),
    ...asset.emergencyMessages.map(() => "emergencia"),
  ]
  if (refs.length > 0) {
    return NextResponse.json(
      { error: "El medio está en uso. Quita las referencias antes de borrarlo.", references: refs },
      { status: 409 }
    )
  }
  const mediaDir = path.resolve(resolveMediaDir())
  for (const key of [asset.storageKey, asset.thumbnailKey]) {
    if (!key) continue
    const target = path.resolve(mediaDir, key)
    if (isInsideDir(mediaDir, target)) await rm(target, { force: true }).catch(() => {})
  }
  await db.mediaAsset.delete({ where: { id } })
  await logAction(auth, "MEDIA_DELETED", "media", asset.name, { resource: "media", resourceId: id })
  return NextResponse.json({ ok: true })
}
