import { NextRequest, NextResponse } from "next/server"
import { authenticateScreenRequest } from "@/lib/signage/screen-auth"
import { resolveScreenStream } from "@/lib/signage/stream-auth"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * GET /api/screen/stream-token — renueva la URL de reproducción de ESTA pantalla.
 *
 * Existe porque la versión del bundle es estable (ETag/304): sin este endpoint
 * el token de 6 h caducaría sin que el player pudiera refrescarlo y el vídeo se
 * cortaría. La identidad sale siempre del token de pairing y la autorización se
 * re-evalúa en cada petición (pantalla activa, emparejada y con esa fuente
 * asignada); nunca se devuelve la streamKey.
 */
export async function GET(req: NextRequest) {
  const screen = await authenticateScreenRequest(req)
  if (!screen) return NextResponse.json({ error: "Pantalla no autenticada" }, { status: 401 })

  const access = await resolveScreenStream(screen.id)
  if (!access) {
    return NextResponse.json({ error: "La pantalla no tiene una fuente de vídeo activa asignada" }, { status: 404 })
  }

  return NextResponse.json(
    { sourceId: access.sourceId, playbackUrl: access.playbackUrl, tokenExpiresAt: access.tokenExpiresAt },
    { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } }
  )
}
