
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { layoutCreate } from "@/lib/signage/validate"
import { readJson } from "@/lib/signage/api"

/** GET/POST /api/admin/layouts — composición declarativa por zonas. */
export async function GET() {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const items = await db.layout.findMany({
    orderBy: [{ status: "asc" }, { name: "asc" }],
    include: { _count: { select: { zones: true, channels: true, screens: true } } },
  })
  return NextResponse.json({ items })
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const v = validateData(layoutCreate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })
  const { zones, ...rest } = v.data
  const canvas =
    rest.aspectRatio === "9:16"
      ? { canvasWidth: 1080, canvasHeight: 1920 }
      : rest.aspectRatio === "1:1"
        ? { canvasWidth: 1080, canvasHeight: 1080 }
        : { canvasWidth: 1920, canvasHeight: 1080 }

  const item = await db.layout.create({
    data: {
      ...rest,
      ...canvas,
      zones: zones
        ? {
            create: zones.map((z, index) => ({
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
          }
        : undefined,
    } as never,
    include: { zones: { orderBy: [{ zIndex: "asc" }, { order: "asc" }] } },
  })
  await logAction(auth, "LAYOUT_CREATED", "layouts", item.name, { resource: "layout", resourceId: item.id })
  return NextResponse.json({ item }, { status: 201 })
}
