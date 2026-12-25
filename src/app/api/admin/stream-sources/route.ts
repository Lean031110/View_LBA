
import { NextRequest, NextResponse } from "next/server"
import { randomBytes } from "crypto"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { validateData } from "@/lib/validators"
import { streamSourceCreate } from "@/lib/signage/validate"
import { readJson } from "@/lib/signage/api"

function newStreamKey(): string {
  // 24 chars URL-safe: válido como stream name RTMP y como segmento de ruta
  return randomBytes(18).toString("base64url")
}

/** GET /api/admin/stream-sources — fuentes SIN claves (solo prefijo + estado). */
export async function GET() {
  const auth = await requireAuth("VIEWER")
  if (isNextResponse(auth)) return auth
  const [items, settings] = await Promise.all([
    db.streamSource.findMany({
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: { _count: { select: { screens: true, channels: true } } },
    }),
    db.settings.findUnique({ where: { id: "main" }, select: { rtmpPort: true, rtmpApp: true } }),
  ])
  return NextResponse.json({
    rtmpPort: settings?.rtmpPort ?? 1935,
    items: items.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      active: s.active,
      app: s.app,
      keyPrefix: s.keyPrefix,
      hasKey: !!s.streamKey,
      hlsUrl: s.hlsUrl,
      fileMediaId: s.fileMediaId,
      fallbackType: s.fallbackType,
      fallbackMessage: s.fallbackMessage,
      fallbackImageUrl: s.fallbackImageUrl,
      fallbackVideoUrl: s.fallbackVideoUrl,
      reconnectPolicy: s.reconnectPolicy,
      maxReconnectMs: s.maxReconnectMs,
      lastPublishedAt: s.lastPublishedAt,
      uses: s._count.screens + s._count.channels,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    })),
  })
}

/**
 * POST /api/admin/stream-sources — crea una fuente con SU PROPIA clave.
 * La clave se devuelve UNA SOLA VEZ (como los tokens de pairing). Rotarla o
 * revocarla no afecta a las demás fuentes.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth
  const v = validateData(streamSourceCreate, await readJson(req))
  if (!v.ok) return NextResponse.json({ error: v.error, field: v.field }, { status: 400 })

  const key = v.data.type === "rtmp_local" ? newStreamKey() : null
  const item = await db.streamSource.create({
    data: {
      ...v.data,
      app: v.data.app ?? "live",
      streamKey: key,
      keyPrefix: key ? key.slice(0, 4) : null,
    } as never,
  })
  await logAction(auth, "STREAM_SOURCE_CREATED", "stream", `${item.name} (${item.type})`, {
    resource: "stream-source",
    resourceId: item.id,
  })
  return NextResponse.json(
    {
      item: { ...item, streamKey: undefined },
      // ÚNICA vez que se muestra la clave
      streamKey: key,
      publish: key
        ? { app: item.app, key, hint: `OBS → Servidor: rtmp://<IP-LAN>:<puerto>/${item.app} · Clave de transmisión: ${key}` }
        : null,
    },
    { status: 201 }
  )
}
