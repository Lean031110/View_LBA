
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { scheduleRuleCreate } from "@/lib/signage/validate"
import { readJson, screenCodesForRuleTarget } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

/** GET/POST /api/admin/schedule-rules — programación por fecha/hora/prioridad. */
export async function GET() {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const items = await db.scheduleRule.findMany({
    orderBy: [{ enabled: "desc" }, { priority: "desc" }, { name: "asc" }],
    include: {
      screen: { select: { id: true, code: true, name: true } },
      group: { select: { id: true, name: true } },
      channel: { select: { id: true, name: true, slug: true } },
      playlist: { select: { id: true, name: true } },
    },
  })
  return NextResponse.json({ items })
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const v = validateData(scheduleRuleCreate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const data = {
    ...v.data,
    startDate: v.data.startDate ? new Date(v.data.startDate) : null,
    endDate: v.data.endDate ? new Date(v.data.endDate) : null,
  }
  const item = await db.scheduleRule.create({ data: data as never })
  await logAction(auth, "SCHEDULE_RULE_CREATED", "schedules", `${item.name} (${item.targetType})`, {
    resource: "schedule-rule",
    resourceId: item.id,
  })
  await notifyScreensUpdate(
    await screenCodesForRuleTarget({ targetType: item.targetType, screenId: item.screenId, groupId: item.groupId, channelId: item.channelId }),
    "schedule"
  )
  return NextResponse.json({ item }, { status: 201 })
}
