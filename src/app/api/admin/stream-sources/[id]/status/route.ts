
import { NextRequest, NextResponse } from "next/server"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { streamControlUrl } from "@/lib/internal-endpoints"

/**
 * GET /api/admin/stream-sources/[id]/status — estado REAL de la fuente
 * (delegado al mini-servicio de streaming). Nunca expone la clave.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  try {
    const res = await fetch(streamControlUrl("/status"), { cache: "no-store", signal: AbortSignal.timeout(2000) })
    if (!res.ok) return NextResponse.json({ error: "stream-service no responde" }, { status: 503 })
    const data = (await res.json()) as { sources?: Record<string, unknown>[] }
    const source = (data.sources ?? []).find((s) => s.id === id) ?? null
    return NextResponse.json({ ok: true, source, service: data })
  } catch {
    return NextResponse.json({ error: "stream-service no disponible" }, { status: 503 })
  }
}
