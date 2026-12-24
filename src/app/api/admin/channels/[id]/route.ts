import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { channelUpdate } from "@/lib/signage/validate"
import { themeRefError } from "@/lib/signage/refs"
import { readJson, notifyChannelChanged } from "@/lib/signage/api"

/** GET /api/admin/channels/[id] — canal + pantallas + programación. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const item = await db.channel.findUnique({
    where: { id },
    include: {
      screens: { select: { id: true, code: true, name: true, location: true, active: true } },
      playlist: { include: { items: { orderBy: { orderIndex: "asc" } } } },
      layout: { include: { zones: { orderBy: [{ zIndex: "asc" }, { order: "asc" }] } } },
      streamSource: true,
      scheduleRules: { orderBy: { priority: "desc" } },
    },
  })
  if (!item) return NextResponse.json({ error: "Canal no encontrado" }, { status: 404 })
  return NextResponse.json({
    item: {
      ...item,
      // El streamKey es un secreto de SERVIDOR: nunca sale por la API.
      streamSource: item.streamSource ? { ...item.streamSource, streamKey: undefined } : null,
      overrides: item.settingsJson ? JSON.parse(item.settingsJson) : {},
      settingsJson: undefined,
    },
  })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const body = await readJson(req)
  const v = validateData(channelUpdate, body)
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })

  const themeErr = await themeRefError(v.data.themeId)
  if (themeErr) return NextResponse.json({ error: themeErr, field: "themeId" }, { status: 400 })

  const { overrides, ...rest } = v.data
  const data: Record<string, unknown> = { ...rest }
  if (overrides !== undefined) data.settingsJson = overrides ? JSON.stringify(overrides) : null
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "Sin cambios válidos" }, { status: 400 })

  if (rest.slug) {
    const dup = await db.channel.findFirst({ where: { slug: rest.slug, id: { not: id } } })
    if (dup) return NextResponse.json({ error: "Slug ya usado por otro canal" }, { status: 409 })
  }

  const item = await db.channel.update({ where: { id }, data: data as never }).catch(() => null)
  if (!item) return NextResponse.json({ error: "Canal no encontrado" }, { status: 404 })

  await logAction(auth, "CHANNEL_UPDATED", "channels", `${item.slug}: ${Object.keys(data).join(",")}`, {
    resource: "channel",
    resourceId: id,
  })
  // Los overrides del canal afectan SOLO a sus pantallas (nunca a las demás).
  await notifyChannelChanged(id, "channel")
  return NextResponse.json({ item })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const channel = await db.channel.findUnique({ where: { id }, include: { _count: { select: { screens: true } } } })
  if (!channel) return NextResponse.json({ error: "Canal no encontrado" }, { status: 404 })
  if (channel.slug === "default") {
    return NextResponse.json({ error: "El canal Default no se puede eliminar" }, { status: 409 })
  }
  const force = new URL(req.url).searchParams.get("force") === "1"
  if (channel._count.screens > 0 && !force) {
    return NextResponse.json(
      { error: `El canal tiene ${channel._count.screens} pantalla(s) asignada(s). Reasígnalas o usa force=1 para desvincularlas.` },
      { status: 409 }
    )
  }
  const screens = await db.screen.findMany({ where: { channelId: id }, select: { code: true } })
  await db.screen.updateMany({ where: { channelId: id }, data: { channelId: null } })
  await db.channel.delete({ where: { id } })
  await logAction(auth, "CHANNEL_DELETED", "channels", `${channel.slug} (${screens.length} pantallas desvinculadas)`, {
    resource: "channel",
    resourceId: id,
  })
  return NextResponse.json({ ok: true, unassigned: screens.length })
}
