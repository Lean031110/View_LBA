
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { notifyScreenChanged } from "@/lib/signage/api"
import type { ScreenBundle } from "@/lib/signage/types"

/**
 * POST /api/admin/publications/[id]/rollback — restaura la configuración
 * efectiva de una publicación anterior sobre la pantalla (como overrides
 * explícitos de pantalla). No borra historial: la vuelta se audita.
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const pub = await db.publication.findUnique({ where: { id } })
  if (!pub || !pub.screenId) return NextResponse.json({ error: "Publicación no encontrada" }, { status: 404 })

  let bundle: ScreenBundle
  try {
    bundle = JSON.parse(pub.payloadJson) as ScreenBundle
  } catch {
    return NextResponse.json({ error: "Publicación corrupta" }, { status: 500 })
  }
  const eff = bundle.effective
  if (!eff) return NextResponse.json({ error: "Publicación sin configuración efectiva" }, { status: 500 })

  // Verificar que los recursos restaurados siguen existiendo (si no, se omite
  // ese campo en vez de dejar una referencia rota en la pantalla).
  const [themeOk, layout, playlist, source] = await Promise.all([
    eff.themeId ? true : false,
    eff.layoutId ? db.layout.findUnique({ where: { id: eff.layoutId }, select: { id: true } }) : Promise.resolve(null),
    eff.playlistId ? db.playlist.findUnique({ where: { id: eff.playlistId }, select: { id: true } }) : Promise.resolve(null),
    eff.streamSourceId ? db.streamSource.findUnique({ where: { id: eff.streamSourceId }, select: { id: true } }) : Promise.resolve(null),
  ])

  const item = await db.screen.update({
    where: { id: pub.screenId },
    data: {
      themeId: themeOk ? eff.themeId : null,
      layoutId: layout?.id ?? null,
      playlistId: playlist?.id ?? null,
      streamSourceId: source?.id ?? null,
      volume: eff.volume,
      muted: eff.muted,
    },
  })
  await logAction(auth, "PUBLICATION_ROLLBACK", "screens", `${item.code} → v${pub.version}`, {
    resource: "publication",
    resourceId: id,
    meta: { screenId: item.id, version: pub.version },
  })
  await notifyScreenChanged(item.id, "rollback")
  return NextResponse.json({ ok: true, item })
}
