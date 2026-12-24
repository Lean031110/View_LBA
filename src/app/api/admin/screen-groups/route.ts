import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { screenGroupCreate } from "@/lib/signage/validate"
import { readJson } from "@/lib/signage/api"

/** GET/POST /api/admin/screen-groups — grupos por localización o función. */
export async function GET() {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const items = await db.screenGroup.findMany({
    orderBy: [{ order: "asc" }, { name: "asc" }],
    include: { _count: { select: { screens: true } } },
  })
  return NextResponse.json({ items })
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const v = validateData(screenGroupCreate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const dup = await db.screenGroup.findUnique({ where: { name: v.data.name } })
  if (dup) return NextResponse.json({ error: "Ya existe un grupo con ese nombre" }, { status: 409 })
  const item = await db.screenGroup.create({ data: v.data as never })
  await logAction(auth, "SCREEN_GROUP_CREATED", "screen-groups", item.name, { resource: "screen-group", resourceId: item.id })
  return NextResponse.json({ item }, { status: 201 })
}
