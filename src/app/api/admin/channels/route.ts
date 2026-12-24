import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { channelCreate } from "@/lib/signage/validate"
import { themeRefError } from "@/lib/signage/refs"
import { readJson, notifyChannelChanged } from "@/lib/signage/api"

/**
 * GET /api/admin/channels — canales con uso real (pantallas asignadas).
 * POST /api/admin/channels — crea un canal reutilizable.
 */
export async function GET() {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const items = await db.channel.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: {
      _count: { select: { screens: true } },
      playlist: { select: { id: true, name: true } },
      layout: { select: { id: true, name: true, status: true } },
      streamSource: { select: { id: true, name: true, type: true } },
    },
  })
  return NextResponse.json({
    items: items.map((c) => ({
      ...c,
      settingsJson: undefined,
      overrides: c.settingsJson ? JSON.parse(c.settingsJson) : {},
    })),
  })
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const body = await readJson(req)
  const v = validateData(channelCreate, body)
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })

  const themeErr = await themeRefError(v.data.themeId)
  if (themeErr) return NextResponse.json({ error: themeErr, field: "themeId" }, { status: 400 })

  const exists = await db.channel.findUnique({ where: { slug: v.data.slug } })
  if (exists) return NextResponse.json({ error: "Ya existe un canal con ese slug" }, { status: 409 })

  const { overrides, ...rest } = v.data
  const item = await db.channel.create({
    data: {
      ...rest,
      settingsJson: overrides ? JSON.stringify(overrides) : null,
    } as never,
  })
  await logAction(auth, "CHANNEL_CREATED", "channels", `${item.slug}: ${item.name}`, {
    resource: "channel",
    resourceId: item.id,
  })
  return NextResponse.json({ item }, { status: 201 })
}
