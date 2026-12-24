import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { buildScreenBundle } from "@/lib/signage/bundle"
import { authenticateScreenRequest, isAdminRequest } from "@/lib/signage/screen-auth"
import { screenReport } from "@/lib/signage/validate"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** Throttle de lastSeenAt: no escribir en SQLite en cada poll del player. */
const lastSeenWrite = new Map<string, number>()
const LAST_SEEN_INTERVAL_MS = 60_000

/**
 * GET /api/screen/config — publicación EFECTIVA de UNA pantalla.
 *
 * Autenticación (en este orden):
 *   1. Admin autenticado + ?screenId=<id>  → PREVIEW (incluye borradores).
 *   2. Pantalla emparejada: headers `x-screen-token` (+ `x-screen-code`).
 *
 * La identidad NUNCA se toma de un screenId libre del cliente: sale del token
 * de pairing. El bundle solo contiene lo que esa pantalla puede reproducir y
 * jamás secretos (stream keys, tokens, datos de administración).
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url)
    const previewId = url.searchParams.get("screenId")

    let screenId: string | null = null
    let preview = false

    if (previewId) {
      if (!(await isAdminRequest())) {
        return NextResponse.json({ error: "Solo un administrador puede previsualizar otra pantalla" }, { status: 401 })
      }
      screenId = previewId
      preview = true
    } else {
      const screen = await authenticateScreenRequest(req)
      if (!screen) return NextResponse.json({ error: "Pantalla no autenticada" }, { status: 401 })
      screenId = screen.id
    }

    const bundle = await buildScreenBundle({ screenId, preview })
    if (!bundle) return NextResponse.json({ error: "Pantalla no encontrada" }, { status: 404 })

    const etag = `"s-${bundle.version}"`
    if (req.headers.get("if-none-match") === etag) {
      return new NextResponse(null, { status: 304, headers: { ETag: etag, "Cache-Control": "no-store" } })
    }

    if (!preview) {
      const now = Date.now()
      if (now - (lastSeenWrite.get(screenId) ?? 0) > LAST_SEEN_INTERVAL_MS) {
        lastSeenWrite.set(screenId, now)
        await db.screen.update({ where: { id: screenId }, data: { lastSeenAt: new Date() } }).catch(() => {})
      }
    }

    return NextResponse.json(bundle, {
      headers: {
        ETag: etag,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return NextResponse.json({ error: "Error construyendo la publicación" }, { status: 500 })
  }
}

/**
 * POST /api/screen/config — la pantalla reporta sus capacidades reales
 * (resolución, versión del player, orientación). Autenticada por token.
 */
export async function POST(req: NextRequest) {
  const screen = await authenticateScreenRequest(req)
  if (!screen) return NextResponse.json({ error: "Pantalla no autenticada" }, { status: 401 })

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const parsed = screenReport.safeParse({
    resolution: typeof body.resolution === "string" ? body.resolution : undefined,
    playerVersion: typeof body.playerVersion === "string" ? body.playerVersion : undefined,
    orientation: body.orientation,
  })
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos de reporte inválidos", field: parsed.error.issues[0]?.path?.[0] }, { status: 400 })
  }

  const data: Record<string, string> = {}
  if (parsed.data.resolution) data.resolution = parsed.data.resolution
  if (parsed.data.playerVersion) data.playerVersion = parsed.data.playerVersion
  if (parsed.data.orientation) data.orientation = parsed.data.orientation

  if (Object.keys(data).length > 0) {
    await db.screen
      .update({ where: { id: screen.id }, data: { ...data, lastSeenAt: new Date() } })
      .catch(() => null)
  }
  return NextResponse.json({ ok: true })
}
