import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { proxyFlv } from "@/lib/stream-proxy"
import { verifyPlaybackToken } from "@/lib/signage/playback-token"
import { isScreenAuthorizedForSource } from "@/lib/signage/stream-auth"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * GET /api/stream/source/[id]/live.flv?t=<token>
 *
 * Reproducción de UNA fuente concreta. El token firmado (fuente + pantalla +
 * expiración) lo emite el bundle autenticado de esa pantalla. La clave RTMP
 * NUNCA se expone: el proxy la añade en el servidor.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const token = new URL(req.url).searchParams.get("t")
  const payload = verifyPlaybackToken(id, token)
  if (!payload) {
    return NextResponse.json({ error: "Token de reproducción inválido o expirado" }, { status: 401 })
  }

  // El token prueba QUIÉN pidió la fuente, pero el derecho se re-evalúa:
  // pairing revocado, pantalla desactivada o fuente reasignada → 403 aunque el
  // token siga vigente hasta 6 h.
  if (!(await isScreenAuthorizedForSource(payload.screenId, id))) {
    return NextResponse.json({ error: "La pantalla ya no tiene acceso a esta fuente" }, { status: 403 })
  }

  const source = await db.streamSource.findUnique({
    where: { id },
    select: { id: true, type: true, active: true, app: true, streamKey: true },
  })
  if (!source || !source.active) {
    return NextResponse.json({ error: "Fuente no disponible" }, { status: 404 })
  }
  if (source.type !== "rtmp_local" || !source.streamKey) {
    return NextResponse.json({ error: "La fuente no es un stream RTMP local" }, { status: 409 })
  }

  return proxyFlv(source.app || "live", source.streamKey)
}
