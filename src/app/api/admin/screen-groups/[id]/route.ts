import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { screenGroupCreate } from "@/lib/signage/validate"
import { readJson, notifyGroupChanged } from "@/lib/signage/api"

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const v = validateData(screenGroupCreate.partial(), await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const item = await db.screenGroup.update({ where: { id }, data: v.data as never }).catch(() => null)
  if (!item) return NextResponse.json({ error: "Grupo no encontrado" }, { status: 404 })
  await logAction(auth, "SCREEN_GROUP_UPDATED", "screen-groups", item.name, { resource: "screen-group", resourceId: id })
  await notifyGroupChanged(id, "screen-group")
  return NextResponse.json({ item })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const group = await db.screenGroup.findUnique({ where: { id }, include: { _count: { select: { screens: true } } } })
  if (!group) return NextResponse.json({ error: "Grupo no encontrado" }, { status: 404 })
  await db.screen.updateMany({ where: { groupId: id }, data: { groupId: null } })
  await db.screenGroup.delete({ where: { id } })
  await logAction(auth, "SCREEN_GROUP_DELETED", "screen-groups", group.name, { resource: "screen-group", resourceId: id })
  return NextResponse.json({ ok: true })
}
