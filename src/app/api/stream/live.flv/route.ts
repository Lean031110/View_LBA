import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { proxyFlv } from "@/lib/stream-proxy"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * GET /api/stream/live.flv — PROXY del stream HTTP-FLV de la fuente GLOBAL.
 *
 * Compatibilidad: instalaciones que aún usan una única clave
 * (Settings.streamKey). Las fuentes independientes por pantalla usan
 * /api/stream/source/[id]/live.flv (token firmado por pantalla).
 *
 * La clave NUNCA viaja al navegador: este proxy server-side la añade y
 * transmite el flujo byte a byte.
 */
export async function GET() {
  const settings = await db.settings.findUnique({
    where: { id: "main" },
    select: { streamKey: true, streamSource: true, rtmpApp: true, streamEnabled: true },
  })

  if (!settings?.streamEnabled) {
    return NextResponse.json({ error: "Transmisión deshabilitada" }, { status: 503 })
  }
  if (settings.streamSource !== "local") {
    return NextResponse.json({ error: "La fuente de transmisión no es el servidor local" }, { status: 409 })
  }
  const key = settings.streamKey?.trim()
  if (!key) {
    return NextResponse.json({ error: "No hay clave de transmisión configurada" }, { status: 503 })
  }

  return proxyFlv(settings.rtmpApp || "live", key)
}
