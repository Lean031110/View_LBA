
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { buildScreenBundle } from "@/lib/signage/bundle"
import { readJson } from "@/lib/signage/api"

/**
 * GET  /api/admin/publications?screenId=&channelId= — historial de versiones.
 * POST /api/admin/publications {screenId} — PUBLICAR: congela el bundle
 *      efectivo actual como versión inmutable (permite rollback y auditoría).
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const url = new URL(req.url)
  const screenId = url.searchParams.get("screenId")
  const channelId = url.searchParams.get("channelId")
  if (!screenId && !channelId) return NextResponse.json({ error: "Indica screenId o channelId" }, { status: 400 })
  const items = await db.publication.findMany({
    where: screenId ? { screenId } : { channelId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { id: true, version: true, createdAt: true, createdBy: true, screenId: true, channelId: true, payloadJson: true },
  })
  return NextResponse.json({
    items: items.map((p) => {
      let summary: Record<string, unknown> = {}
      try {
        const parsed = JSON.parse(p.payloadJson) as { effective?: Record<string, unknown>; layout?: { name?: string }; playlist?: { name?: string } }
        summary = {
          themeId: parsed.effective?.themeId,
          layout: parsed.layout?.name ?? null,
          playlist: parsed.playlist?.name ?? null,
        }
      } catch {}
      return { ...p, payloadJson: undefined, summary }
    }),
  })
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const body = await readJson(req)
  const screenId = typeof body.screenId === "string" ? body.screenId : ""
  if (!screenId) return NextResponse.json({ error: "screenId requerido" }, { status: 400 })

  const bundle = await buildScreenBundle({ screenId, preview: true })
  if (!bundle) return NextResponse.json({ error: "Pantalla no encontrada" }, { status: 404 })

  const last = await db.publication.findFirst({ where: { screenId }, orderBy: { version: "desc" }, select: { version: true } })
  const item = await db.publication.create({
    data: {
      screenId,
      channelId: bundle.screen.channelId,
      version: (last?.version ?? 0) + 1,
      payloadJson: JSON.stringify(bundle),
      createdBy: auth.name,
    },
    select: { id: true, version: true, createdAt: true },
  })
  await logAction(auth, "PUBLICATION_CREATED", "screens", `${bundle.screen.code} v${item.version}`, {
    resource: "publication",
    resourceId: item.id,
    meta: { screenId, version: item.version, bundleVersion: bundle.version },
  })
  return NextResponse.json({ item, bundleVersion: bundle.version }, { status: 201 })
}
