
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { scheduleRuleUpdate } from "@/lib/signage/validate"
import { readJson, screenCodesForRuleTarget } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const before = await db.scheduleRule.findUnique({ where: { id } })
  if (!before) return NextResponse.json({ error: "Regla no encontrada" }, { status: 404 })
  const v = validateData(scheduleRuleUpdate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const data: Record<string, unknown> = { ...v.data }
  if (v.data.startDate !== undefined) data.startDate = v.data.startDate ? new Date(v.data.startDate) : null
  if (v.data.endDate !== undefined) data.endDate = v.data.endDate ? new Date(v.data.endDate) : null
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "Sin cambios válidos" }, { status: 400 })
  const item = await db.scheduleRule.update({ where: { id }, data: data as never })
  await logAction(auth, "SCHEDULE_RULE_UPDATED", "schedules", item.name, { resource: "schedule-rule", resourceId: id })
  const codes = new Set([
    ...(await screenCodesForRuleTarget({ targetType: before.targetType, screenId: before.screenId, groupId: before.groupId, channelId: before.channelId })),
    ...(await screenCodesForRuleTarget({ targetType: item.targetType, screenId: item.screenId, groupId: item.groupId, channelId: item.channelId })),
  ])
  await notifyScreensUpdate([...codes], "schedule")
  return NextResponse.json({ item })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const rule = await db.scheduleRule.findUnique({ where: { id } })
  if (!rule) return NextResponse.json({ error: "Regla no encontrada" }, { status: 404 })
  const codes = await screenCodesForRuleTarget({
    targetType: rule.targetType,
    screenId: rule.screenId,
    groupId: rule.groupId,
    channelId: rule.channelId,
  })
  await db.scheduleRule.delete({ where: { id } })
  await logAction(auth, "SCHEDULE_RULE_DELETED", "schedules", rule.name, { resource: "schedule-rule", resourceId: id })
  await notifyScreensUpdate(codes, "schedule")
  return NextResponse.json({ ok: true })
}
