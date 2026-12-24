
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { screenCodesForRuleTarget } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

/** DELETE /api/admin/emergency/[id] — retira el overlay inmediatamente. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const item = await db.emergencyMessage.findUnique({ where: { id } })
  if (!item) return NextResponse.json({ error: "Emergencia no encontrada" }, { status: 404 })
  await db.emergencyMessage.update({ where: { id }, data: { active: false, expiresAt: new Date() } })
  await logAction(auth, "EMERGENCY_RETIRED", "screens", item.message.slice(0, 80), {
    resource: "emergency",
    resourceId: id,
  })
  const codes = await screenCodesForRuleTarget({
    targetType: item.scopeType === "all" ? "all" : item.scopeType,
    screenId: item.scopeType === "screen" ? item.scopeId : null,
    groupId: item.scopeType === "group" ? item.scopeId : null,
  })
  await notifyScreensUpdate(codes, "emergency")
  return NextResponse.json({ ok: true })
}
