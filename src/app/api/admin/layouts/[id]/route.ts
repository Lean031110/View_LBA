
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { layoutUpdate } from "@/lib/signage/validate"
import { readJson, screenCodesForLayout } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const item = await db.layout.findUnique({
    where: { id },
    include: {
      zones: { orderBy: [{ zIndex: "asc" }, { order: "asc" }] },
      channels: { select: { id: true, name: true, slug: true } },
      screens: { select: { id: true, code: true, name: true } },
    },
  })
  if (!item) return NextResponse.json({ error: "Layout no encontrado" }, { status: 404 })
  return NextResponse.json({
    item: { ...item, zones: item.zones.map((z) => ({ ...z, config: JSON.parse(z.configJson || "{}") })) },
  })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const v = validateData(layoutUpdate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const { zones, ...rest } = v.data
  const current = await db.layout.findUnique({ where: { id } })
  if (!current) return NextResponse.json({ error: "Layout no encontrado" }, { status: 404 })

  const aspect = rest.aspectRatio ?? current.aspectRatio
  const canvas =
    rest.aspectRatio === undefined
      ? {}
      : aspect === "9:16"
        ? { canvasWidth: 1080, canvasHeight: 1920 }
        : aspect === "1:1"
          ? { canvasWidth: 1080, canvasHeight: 1080 }
          : { canvasWidth: 1920, canvasHeight: 1080 }

  // Un cambio de zonas SIEMPRE vuelve a borrador (no se publica por accidente).
  const item = await db.$transaction(async (tx) => {
    if (zones) {
      await tx.layoutZone.deleteMany({ where: { layoutId: id } })
      await tx.layoutZone.createMany({
        data: zones.map((z, index) => ({
          layoutId: id,
          name: z.name,
          x: z.x,
          y: z.y,
          width: z.width,
          height: z.height,
          zIndex: z.zIndex ?? index,
          widgetType: z.widgetType,
          configJson: JSON.stringify(z.config ?? {}),
          fit: z.fit ?? "cover",
          opacity: z.opacity ?? 1,
          visible: z.visible ?? true,
          order: index,
        })),
      })
    }
    return tx.layout.update({
      where: { id },
      data: {
        ...rest,
        ...canvas,
        ...(zones ? { status: "draft" } : {}),
        version: { increment: 1 },
      } as never,
      include: { zones: { orderBy: [{ zIndex: "asc" }, { order: "asc" }] } },
    })
  })
  await logAction(auth, "LAYOUT_UPDATED", "layouts", item.name, { resource: "layout", resourceId: id })
  await notifyScreensUpdate(await screenCodesForLayout(id), "layout")
  return NextResponse.json({ item })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const layout = await db.layout.findUnique({ where: { id }, include: { _count: { select: { channels: true, screens: true } } } })
  if (!layout) return NextResponse.json({ error: "Layout no encontrado" }, { status: 404 })
  const uses = layout._count.channels + layout._count.screens
  const force = new URL(req.url).searchParams.get("force") === "1"
  if (uses > 0 && !force) {
    return NextResponse.json({ error: `El layout se usa en ${uses} lugar(es). Usa force=1 para desvincularlo.`, uses }, { status: 409 })
  }
  const codes = await screenCodesForLayout(id)
  await db.layout.delete({ where: { id } })
  await logAction(auth, "LAYOUT_DELETED", "layouts", layout.name, { resource: "layout", resourceId: id })
  await notifyScreensUpdate(codes, "layout")
  return NextResponse.json({ ok: true })
}
