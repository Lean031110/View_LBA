
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { streamSourceUpdate } from "@/lib/signage/validate"
import { readJson, screenCodesForStreamSource } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const v = validateData(streamSourceUpdate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  if (Object.keys(v.data).length === 0) return NextResponse.json({ error: "Sin cambios válidos" }, { status: 400 })
  const item = await db.streamSource.update({ where: { id }, data: v.data as never }).catch(() => null)
  if (!item) return NextResponse.json({ error: "Fuente no encontrada" }, { status: 404 })
  await logAction(auth, "STREAM_SOURCE_UPDATED", "stream", item.name, { resource: "stream-source", resourceId: id })
  await notifyScreensUpdate(await screenCodesForStreamSource(id), "stream")
  return NextResponse.json({ item: { ...item, streamKey: undefined } })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const source = await db.streamSource.findUnique({ where: { id }, include: { _count: { select: { screens: true, channels: true } } } })
  if (!source) return NextResponse.json({ error: "Fuente no encontrada" }, { status: 404 })
  const uses = source._count.screens + source._count.channels
  const force = new URL(req.url).searchParams.get("force") === "1"
  if (uses > 0 && !force) {
    return NextResponse.json({ error: `La fuente se usa en ${uses} lugar(es). Usa force=1 para desvincularla.`, uses }, { status: 409 })
  }
  const codes = await screenCodesForStreamSource(id)
  await db.screen.updateMany({ where: { streamSourceId: id }, data: { streamSourceId: null } })
  await db.channel.updateMany({ where: { streamSourceId: id }, data: { streamSourceId: null } })
  await db.streamSource.delete({ where: { id } })
  await logAction(auth, "STREAM_SOURCE_DELETED", "stream", source.name, { resource: "stream-source", resourceId: id })
  await notifyScreensUpdate(codes, "stream")
  return NextResponse.json({ ok: true })
}
