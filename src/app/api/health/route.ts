import { NextResponse } from "next/server"
import { access, mkdir, constants } from "fs/promises"
import { db } from "@/lib/db"
import { resolveMediaDir, dirSizeBytes, mediaQuotaMB } from "@/lib/media"
import { realtimeInternalUrl, streamControlUrl } from "@/lib/internal-endpoints"

export const dynamic = "force-dynamic"

/**
 * GET /api/health — Health REAL de la plataforma (FASE 25).
 *
 * Comprueba (con timeouts cortos, sin secretos en la respuesta):
 *   · database : SELECT 1 con timeout (SQLite viva/accesible)
 *   · storage  : MEDIA_DIR existe/creable + escribible + uso vs cuota
 *   · realtime : mini-servicio :3004/health (socket.io de pantallas/admins)
 *   · stream   : mini-servicio :8100/health (RTMP/HTTP-FLV de OBS/TVs)
 *
 * Semántica de estados:
 *   · ok        (200) — todo operativo
 *   · degraded  (200) — la app SIRVE contenido pero falta algún componente
 *                       (realtime/stream caídos o almacenamiento no escribible):
 *                       las TVs siguen mostrando contenido con polling de respaldo
 *   · unhealthy (503) — base de datos caída: la plataforma no funciona
 *
 * Consumidores: watchdog de la TV (30s), supervisors, CI/deploy (wait-for-ready).
 */
const REALTIME_HEALTH = process.env.REALTIME_HEALTH_URL ?? realtimeInternalUrl("/health")
const STREAM_HEALTH = process.env.STREAM_HEALTH_URL ?? streamControlUrl("/health")
const PROBE_TIMEOUT_MS = 1500

// Tamaño del directorio de medios CACHEADO (TTL 60s): recorrer cientos de
// archivos en cada poll de cada TV sería costoso; la cifra exacta al minuto
// basta para salud/cuota (la cuota exacta la impone el upload en cada POST).
let mediaUsageCache: { at: number; bytes: number } | null = null
const MEDIA_USAGE_TTL_MS = 60_000

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      p,
      new Promise<null>((res) => {
        timer = setTimeout(() => res(null), ms)
      }),
    ])
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function checkDatabase(): Promise<boolean> {
  // SQLite bloqueada/colgada → null → false (sin colgar el health)
  const r = await withTimeout(db.$queryRaw`SELECT 1`, PROBE_TIMEOUT_MS)
  return r !== null
}

interface ServiceProbe {
  ok: boolean
  detail?: Record<string, unknown>
}

/**
 * Sonda de un mini-servicio. Devuelve también el detalle PUBLICABLE (puertos y
 * flags, nunca claves) para que el health del panel no sea un simple booleano.
 */
async function checkService(url: string): Promise<ServiceProbe> {
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
    return { ok: res.ok, detail: body ?? undefined }
  } catch {
    return { ok: false }
  }
}

interface StorageHealth {
  ok: boolean
  writable: boolean
  usedBytes: number | null
  quotaBytes: number | null
  quotaExceeded: boolean | null
}

async function checkStorage(): Promise<StorageHealth> {
  try {
    const dir = resolveMediaDir()
    await mkdir(dir, { recursive: true })
    await access(dir, constants.W_OK)
    if (!mediaUsageCache || Date.now() - mediaUsageCache.at > MEDIA_USAGE_TTL_MS) {
      mediaUsageCache = { at: Date.now(), bytes: await dirSizeBytes(dir) }
    }
    const quotaBytes = mediaQuotaMB() * 1024 * 1024
    return {
      ok: true,
      writable: true,
      usedBytes: mediaUsageCache.bytes,
      quotaBytes,
      quotaExceeded: mediaUsageCache.bytes >= quotaBytes,
    }
  } catch {
    return { ok: false, writable: false, usedBytes: null, quotaBytes: null, quotaExceeded: null }
  }
}

export async function GET() {
  const [databaseOk, storage, realtime, stream] = await Promise.all([
    checkDatabase(),
    checkStorage(),
    checkService(REALTIME_HEALTH),
    checkService(STREAM_HEALTH),
  ])

  const status = !databaseOk ? "unhealthy" : !storage.ok || !realtime.ok || !stream.ok ? "degraded" : "ok"
  const httpStatus = status === "unhealthy" ? 503 : 200

  return NextResponse.json(
    {
      status,
      database: { ok: databaseOk },
      storage,
      realtime: {
        ok: realtime.ok,
        socketPort: realtime.detail?.socketPort ?? null,
        screensOnline: realtime.detail?.screensOnline ?? null,
        uptimeSec: realtime.detail?.uptimeSec ?? null,
      },
      stream: {
        ok: stream.ok,
        // El servicio solo responde 200 si el listener RTMP está vivo; el flag
        // FLV distingue "OBS puede publicar" de "las TVs pueden reproducir".
        rtmpListening: stream.detail?.rtmpListening ?? null,
        httpFlvListening: stream.detail?.httpFlvListening ?? null,
        live: stream.detail?.live ?? null,
        uptimeSec: stream.detail?.uptimeSec ?? null,
      },
      ts: Date.now(),
    },
    { status: httpStatus, headers: { "Cache-Control": "no-store" } }
  )
}
