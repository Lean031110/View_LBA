
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { playlistCreate } from "@/lib/signage/validate"
import { readJson } from "@/lib/signage/api"

/** GET/POST /api/admin/playlists */
export async function GET() {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const items = await db.playlist.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { _count: { select: { items: true, channels: true, screens: true, scheduleRules: true } } },
  })
  return NextResponse.json({
    items: items.map((p) => ({ ...p, itemCount: p._count.items, uses: p._count.channels + p._count.screens + p._count.scheduleRules })),
  })
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const v = validateData(playlistCreate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const item = await db.playlist.create({ data: v.data as never })
  await logAction(auth, "PLAYLIST_CREATED", "playlists", item.name, { resource: "playlist", resourceId: item.id })
  return NextResponse.json({ item }, { status: 201 })
}
