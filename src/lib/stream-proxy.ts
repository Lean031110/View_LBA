/**
 * ViewLBA — Proxy HTTP-FLV compartido (same-origin, sin secretos en el cliente).
 *
 * Tanto la fuente global histórica como las fuentes POR PANTALLA reproducen a
 * través de este proxy: la clave RTMP vive solo en el servidor y el navegador
 * únicamente ve una URL same-origin (con token de reproducción firmado).
 */
import { NextResponse } from "next/server"

const STREAM_SERVICE_FLV = process.env.STREAM_SERVICE_FLV_URL || "http://127.0.0.1:8000"
const CONNECT_TIMEOUT_MS = 5000
const IDLE_TIMEOUT_MS = 15_000

/** Envuelve el flujo con un watchdog de inactividad (stream vivo 24/7). */
function withIdleTimeout(
  source: ReadableStream<Uint8Array>,
  onAbort: () => void,
  idleMs = IDLE_TIMEOUT_MS
): ReadableStream<Uint8Array> {
  let timer: ReturnType<typeof setTimeout> | null = null
  let controller: TransformStreamDefaultController<Uint8Array> | null = null
  const disarm = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const arm = () => {
    disarm()
    timer = setTimeout(() => {
      try {
        controller?.error(new Error("stream idle timeout"))
      } catch {}
      onAbort()
      source.cancel().catch(() => {})
    }, idleMs)
  }
  const transformer = {
    transform(chunk: Uint8Array, ctrl: TransformStreamDefaultController<Uint8Array>) {
      controller = ctrl
      arm()
      ctrl.enqueue(chunk)
    },
    flush() {
      disarm()
    },
    cancel() {
      disarm()
      onAbort()
      source.cancel().catch(() => {})
    },
  } as unknown as Transformer<Uint8Array, Uint8Array>

  return source.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(transformer))
}

/**
 * Transmite `http://127.0.0.1:8000/<app>/<key>.flv` al cliente en streaming.
 * Nunca incluye la clave en la respuesta.
 */
export async function proxyFlv(app: string, key: string): Promise<Response> {
  const ac = new AbortController()
  const connectTimer = setTimeout(() => ac.abort(), CONNECT_TIMEOUT_MS)
  const upstream = await fetch(`${STREAM_SERVICE_FLV}/${encodeURIComponent(app)}/${encodeURIComponent(key)}.flv`, {
    cache: "no-store",
    headers: { "User-Agent": "signage-flv-proxy/1.0" },
    signal: ac.signal,
  }).catch(() => null)
  clearTimeout(connectTimer)

  if (!upstream || !upstream.ok || !upstream.body) {
    ac.abort()
    return NextResponse.json({ error: "Stream no disponible" }, { status: 503 })
  }

  const body = withIdleTimeout(upstream.body as ReadableStream<Uint8Array>, () => ac.abort())
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "video/x-flv",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  })
}
