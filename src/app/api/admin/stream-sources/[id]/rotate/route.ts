
import { NextRequest, NextResponse } from "next/server"
import { randomBytes } from "crypto"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { screenCodesForStreamSource } from "@/lib/signage/api"
import { notifyScreensUpdate } from "@/lib/realtime"

/**
 * POST /api/admin/stream-sources/[id]/rotate — rota la clave de ESTA fuente.
 * Las demás fuentes no se tocan. La clave nueva se devuelve UNA vez y la
 * anterior queda inválida de inmediato (el stream-service la relee en ≤2 s).
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const { id } = await params
  const source = await db.streamSource.findUnique({ where: { id } })
  if (!source) return NextResponse.json({ error: "Fuente no encontrada" }, { status: 404 })
  if (source.type !== "rtmp_local") {
    return NextResponse.json({ error: "Solo las fuentes RTMP locales tienen clave" }, { status: 400 })
  }
  const key = randomBytes(18).toString("base64url")
  const item = await db.streamSource.update({
    where: { id },
    data: { streamKey: key, keyPrefix: key.slice(0, 4) },
  })
  await logAction(auth, "STREAM_KEY_ROTATED", "stream", `${source.name}: clave rotada`, {
    resource: "stream-source",
    resourceId: id,
  })
  await notifyScreensUpdate(await screenCodesForStreamSource(id), "stream")
  return NextResponse.json({
    ok: true,
    streamKey: key,
    publish: { app: item.app, key },
  })
}
