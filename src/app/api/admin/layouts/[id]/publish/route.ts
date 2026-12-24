
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { screenCodesForLayout } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

/**
 * POST /api/admin/layouts/[id]/publish — publica el layout (o lo vuelve a
 * borrador con {status:"draft"}). Un layout en borrador NO llega a las TVs.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const body = (await req.json().catch(() => ({}))) as { status?: string }
  const status = body.status === "draft" ? "draft" : "published"
  const layout = await db.layout.findUnique({ where: { id } })
  if (!layout) return NextResponse.json({ error: "Layout no encontrado" }, { status: 404 })

  const item = await db.layout.update({
    where: { id },
    data: {
      status,
      publishedAt: status === "published" ? new Date() : null,
      version: { increment: 1 },
    },
  })
  await logAction(auth, status === "published" ? "LAYOUT_PUBLISHED" : "LAYOUT_UNPUBLISHED", "layouts", layout.name, {
    resource: "layout",
    resourceId: id,
  })
  await notifyScreensUpdate(await screenCodesForLayout(id), "layout")
  return NextResponse.json({ item })
}
