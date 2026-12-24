import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { pickFields, readBody, logAction } from "@/lib/crud"
import { broadcast, notifyScreensUpdate } from "@/lib/realtime"
import { validateData } from "@/lib/validators"
import { screenAssignment } from "@/lib/signage/validate"
import { themeRefError } from "@/lib/signage/refs"

const SPEC = {
  name: "s",
  location: "s?",
  notes: "s?",
  active: "b",
  // FASE 7: deviceId de salida de audio de ESTA pantalla (elegido de la
  // lista que reporta el propio navegador del TV)
  audioDeviceId: "s?",
}

/**
 * PUT /api/admin/screens/[id] — datos de la pantalla Y asignación editorial.
 *
 * Asignación (multipantalla v3.3): grupo, canal, tema, layout, playlist,
 * fuente de vídeo, volumen, mute y overrides propios. Precedencia efectiva:
 * override de pantalla > canal > default. Cada referencia se valida contra la
 * DB (no se aceptan ids inexistentes).
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const body = await readBody(req)
  const data: Record<string, unknown> = pickFields(body, SPEC)

  const hasAssignment = ["groupId", "channelId", "orientation", "themeId", "layoutId", "playlistId", "streamSourceId", "volume", "muted", "overrides"].some(
    (k) => k in body
  )
  if (hasAssignment) {
    const v = validateData(screenAssignment, body)
    if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
    const a = v.data
    // Validación de existencia de cada referencia (evita asignaciones rotas)
    if (a.themeId) {
      const err = await themeRefError(a.themeId)
      if (err) return NextResponse.json({ error: err, field: "themeId" }, { status: 400 })
    }
    if (a.groupId) {
      const g = await db.screenGroup.findUnique({ where: { id: a.groupId } })
      if (!g) return NextResponse.json({ error: "El grupo no existe", field: "groupId" }, { status: 400 })
    }
    if (a.channelId) {
      const c = await db.channel.findUnique({ where: { id: a.channelId } })
      if (!c) return NextResponse.json({ error: "El canal no existe", field: "channelId" }, { status: 400 })
    }
    if (a.layoutId) {
      const l = await db.layout.findUnique({ where: { id: a.layoutId } })
      if (!l) return NextResponse.json({ error: "El layout no existe", field: "layoutId" }, { status: 400 })
    }
    if (a.playlistId) {
      const pl = await db.playlist.findUnique({ where: { id: a.playlistId } })
      if (!pl) return NextResponse.json({ error: "La playlist no existe", field: "playlistId" }, { status: 400 })
    }
    if (a.streamSourceId) {
      const src = await db.streamSource.findUnique({ where: { id: a.streamSourceId } })
      if (!src) return NextResponse.json({ error: "La fuente de vídeo no existe", field: "streamSourceId" }, { status: 400 })
    }
    for (const key of ["groupId", "channelId", "layoutId", "playlistId", "streamSourceId"] as const) {
      if (key in a) data[key] = a[key] ?? null
    }
    if (a.orientation !== undefined) data.orientation = a.orientation
    if (a.themeId !== undefined) data.themeId = a.themeId || null
    if (a.volume !== undefined) data.volume = a.volume
    if (a.muted !== undefined) data.muted = a.muted
    if (a.overrides !== undefined) data.overridesJson = a.overrides ? JSON.stringify(a.overrides) : null
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Sin cambios válidos" }, { status: 400 })
  }
  const item = await db.screen.update({ where: { id }, data: data as never }).catch(() => null)
  if (!item) return NextResponse.json({ error: "Pantalla no encontrada" }, { status: 404 })
  await logAction(auth, "SCREEN_UPDATED", "screens", `${item.code}: ${Object.keys(data).join(",")}`, { resource: "screen", resourceId: item.id })
  if (hasAssignment) await notifyScreensUpdate([item.code], "screen-assignment")

  // FASE 7: si cambió la salida de audio de esta pantalla, aplicarla EN VIVO
  // (el TV valida que el deviceId pertenezca a sus propios dispositivos)
  if ("audioDeviceId" in data) {
    const s = await db.settings.findUnique({ where: { id: "main" }, select: { audioVolume: true, audioMuted: true } })
    await broadcast(
      "audio:config",
      { volume: s?.audioVolume ?? 80, muted: s?.audioMuted ?? true, deviceId: item.audioDeviceId },
      "screens",
      item.code
    )
  }
  const { tokenHash: _hash, ...safe } = item
  return NextResponse.json({ item: safe })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const item = await db.screen.delete({ where: { id } }).catch(() => null)
  if (!item) return NextResponse.json({ error: "Pantalla no encontrada" }, { status: 404 })
  await logAction(auth, "SCREEN_DELETED", "screens", item.code, { resource: "screen", resourceId: item.id })
  return NextResponse.json({ ok: true })
}
