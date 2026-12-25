
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { emergencyCreate } from "@/lib/signage/validate"
import { readJson, screenCodesForRuleTarget } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

/** GET/POST /api/admin/emergency — overlay temporal con alcance y expiración. */
export async function GET() {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const items = await db.emergencyMessage.findMany({
    where: { active: true, expiresAt: { gt: new Date() } },
    orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
  })
  return NextResponse.json({ items })
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const v = validateData(emergencyCreate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })

  const expiresAt = v.data.expiresAt
    ? new Date(v.data.expiresAt)
    : new Date(Date.now() + (v.data.durationMinutes ?? 30) * 60_000)
  if (expiresAt.getTime() <= Date.now()) {
    return NextResponse.json({ error: "expiresAt debe estar en el futuro" }, { status: 400 })
  }

  const item = await db.emergencyMessage.create({
    data: {
      scopeType: v.data.scopeType,
      scopeId: v.data.scopeId ?? null,
      message: v.data.message,
      mediaAssetId: v.data.mediaAssetId ?? null,
      priority: v.data.priority ?? 100,
      expiresAt,
      createdBy: auth.uid,
    },
  })
  await logAction(auth, "EMERGENCY_CREATED", "screens", `${item.scopeType}: ${item.message.slice(0, 80)}`, {
    resource: "emergency",
    resourceId: item.id,
  })
  // Solo las pantallas del alcance seleccionado reciben el overlay.
  const codes = await screenCodesForRuleTarget({
    targetType: item.scopeType === "all" ? "all" : item.scopeType,
    screenId: item.scopeType === "screen" ? item.scopeId : null,
    groupId: item.scopeType === "group" ? item.scopeId : null,
  })
  await notifyScreensUpdate(codes, "emergency")
  return NextResponse.json({ item }, { status: 201 })
}
