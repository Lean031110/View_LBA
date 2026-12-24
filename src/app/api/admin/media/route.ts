
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"

/**
 * GET /api/admin/media — biblioteca multimedia con búsqueda, filtros y
 * paginación. Devuelve metadatos + URL de reproducción + nº de usos.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const url = new URL(req.url)
  const q = (url.searchParams.get("q") || "").trim()
  const kind = url.searchParams.get("kind")
  const folder = url.searchParams.get("folder")
  const favorite = url.searchParams.get("favorite")
  const status = url.searchParams.get("status")
  const page = Math.max(1, Number(url.searchParams.get("page") || 1))
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 40)))

  const where: Record<string, unknown> = {}
  if (q) where.name = { contains: q }
  if (kind) where.kind = kind
  if (folder !== null && folder !== "") where.folder = folder
  if (favorite === "1" || favorite === "true") where.favorite = true
  if (status) where.status = status

  const [total, rows] = await Promise.all([
    db.mediaAsset.count({ where: where as never }),
    db.mediaAsset.findMany({
      where: where as never,
      orderBy: [{ favorite: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: { _count: { select: { playlistItems: true, streamSources: true, emergencyMessages: true } } },
    }),
  ])

  return NextResponse.json({
    total,
    page,
    limit,
    items: rows.map((m) => ({
      ...m,
      url: `/api/files/${m.storageKey.split("/").map(encodeURIComponent).join("/")}`,
      thumbnailUrl: m.thumbnailKey ? `/api/files/${m.thumbnailKey.split("/").map(encodeURIComponent).join("/")}` : null,
      tags: JSON.parse(m.tagsJson || "[]"),
      uses: m._count.playlistItems + m._count.streamSources + m._count.emergencyMessages,
      _count: undefined,
    })),
  })
}
