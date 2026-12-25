/**
 * MULTIPANTALLA (v3.3) — Integración de la publicación por pantalla.
 *
 * Requiere el servidor en marcha (dev/standalone) con el seed demo.
 * Si no hay servidor, el bloque se OMITE de forma visible (nunca "pasa" sin
 * correr). Verifica:
 *   · /api/screen/config exige identidad (401 sin token)
 *   · el admin puede previsualizar una pantalla
 *   · el bundle NO contiene secretos (streamKey / tokenHash)
 *   · dos pantallas con temas distintos producen configuraciones distintas
 *   · el ETag/version es estable para el mismo estado
 *   · un tema inexistente se rechaza (400) y la respuesta PUT no filtra tokenHash
 *   · el token de pairing identifica a UNA pantalla y ETag devuelve 304
 */
import { describe, it, expect, beforeAll } from "bun:test"

const APP_URL = process.env.APP_URL ?? "http://127.0.0.1:3000"

async function api(
  method: string,
  path: string,
  body?: unknown,
  cookie?: string
): Promise<{ status: number; data: unknown; headers: Headers }> {
  const res = await fetch(`${APP_URL}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data: unknown = null
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: res.status, data, headers: res.headers }
}

const SERVER_UP = await (async () => {
  try {
    const r = await fetch(`${APP_URL}/api/health`, { signal: AbortSignal.timeout(1500) })
    return r.ok
  } catch {
    return false
  }
})()

/** Lista de rutas cuyo valor difiere entre dos bundles (ignora serverTime). */
function diffBundles(x: unknown, y: unknown, path = ""): string[] {
  if (Array.isArray(x) && Array.isArray(y)) {
    if (x.length !== y.length) return [`${path} (longitud ${x.length} ≠ ${y.length})`]
    return x.flatMap((v, i) => diffBundles(v, y[i], `${path}[${i}]`))
  }
  if (x && y && typeof x === "object" && typeof y === "object") {
    const keys = new Set([...Object.keys(x as object), ...Object.keys(y as object)])
    return [...keys]
      .filter((k) => k !== "serverTime")
      .flatMap((k) => diffBundles((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}/${k}`))
  }
  return x === y ? [] : [`${path}: ${JSON.stringify(x)} → ${JSON.stringify(y)}`]
}

interface ScreenRow {
  id: string
  code: string
  themeId: string | null
  channelId: string | null
}

describe.skipIf(!SERVER_UP)("publicación por pantalla (integración)", () => {
  let cookie = ""
  let screens: ScreenRow[] = []
  let channelId = ""

  beforeAll(async () => {
    const res = await api("POST", "/api/auth/login", { email: "admin@restaurante.com", password: "admin123" })
    cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]
  })

  it("sin token → 401 (la identidad no se toma del cliente)", async () => {
    expect((await api("GET", "/api/screen/config")).status).toBe(401)
    expect((await api("GET", "/api/screen/config?screenId=cualquiera")).status).toBe(401)
    expect((await api("GET", "/api/admin/channels")).status).toBe(401)
    expect((await api("GET", "/api/admin/media")).status).toBe(401)
  })

  it("admin autenticado lista pantallas", async () => {
    if (!cookie) return // sin seed no hay sesión
    const r = await api("GET", "/api/admin/screens", undefined, cookie)
    expect(r.status).toBe(200)
    screens = (r.data as { items: ScreenRow[] }).items
    expect(Array.isArray(screens)).toBe(true)
  })

  it("crea un canal reutilizable y lo lista", async () => {
    if (!cookie) return
    const slug = `it-${Date.now()}`
    const created = await api("POST", "/api/admin/channels", { name: "Canal IT", slug }, cookie)
    if (created.status === 403) return // licencia trial sin multi-pantalla
    expect(created.status).toBe(201)
    channelId = (created.data as { item: { id: string } }).item.id
    const list = await api("GET", "/api/admin/channels", undefined, cookie)
    const items = (list.data as { items: { id: string; slug: string }[] }).items
    expect(items.some((c) => c.id === channelId)).toBe(true)
  })

  it("preview admin: bundle sin secretos y versión estable", async () => {
    if (!cookie || screens.length === 0) return
    const screen = screens[0]
    const a = await api("GET", `/api/screen/config?screenId=${screen.id}`, undefined, cookie)
    expect(a.status).toBe(200)
    const raw = JSON.stringify(a.data)
    expect(raw).not.toContain("streamKey")
    expect(raw).not.toContain("tokenHash")
    expect(raw).not.toContain("REALTIME_TOKEN")
    const b = await api("GET", `/api/screen/config?screenId=${screen.id}`, undefined, cookie)
    // Diagnóstico: si la versión oscila, se imprime QUÉ campo cambió (el hash
    // depende del contenido completo, no solo de los ids).
    if ((a.data as { version: string }).version !== (b.data as { version: string }).version) {
      console.error("version inestable:", diffBundles(a.data, b.data))
    }
    expect((b.data as { version: string }).version).toBe((a.data as { version: string }).version)
    expect(a.headers.get("etag")).toBe(b.headers.get("etag"))
  })

  it("asignar canal cambia la configuración efectiva SOLO de esa pantalla", async () => {
    if (!cookie || !channelId || screens.length === 0) return
    const [s1, s2] = screens
    const original = { channelId: s1.channelId }
    const put = await api("PUT", `/api/admin/screens/${s1.id}`, { channelId }, cookie)
    expect(put.status).toBe(200)

    const b1 = await api("GET", `/api/screen/config?screenId=${s1.id}`, undefined, cookie)
    expect((b1.data as { screen: { channelId: string } }).screen.channelId).toBe(channelId)
    expect((b1.data as { channel: { id: string } | null }).channel?.id).toBe(channelId)

    if (s2) {
      const b2 = await api("GET", `/api/screen/config?screenId=${s2.id}`, undefined, cookie)
      expect((b2.data as { screen: { id: string } }).screen.id).toBe(s2.id)
      expect((b2.data as { screen: { channelId: string | null } }).screen.channelId).not.toBe(channelId)
    }
    // restaurar
    await api("PUT", `/api/admin/screens/${s1.id}`, { channelId: original.channelId }, cookie)
  })

  it("dos pantallas con temas distintos producen bundles distintos", async () => {
    if (!cookie || screens.length < 2) return
    const [s1, s2] = screens
    const before1 = s1.themeId
    const before2 = s2.themeId
    await api("PUT", `/api/admin/screens/${s1.id}`, { themeId: "default" }, cookie)
    await api("PUT", `/api/admin/screens/${s2.id}`, { themeId: "viewlba-neon" }, cookie)
    const b1 = await api("GET", `/api/screen/config?screenId=${s1.id}`, undefined, cookie)
    const b2 = await api("GET", `/api/screen/config?screenId=${s2.id}`, undefined, cookie)
    const t1 = (b1.data as { theme: { id: string } }).theme.id
    const t2 = (b2.data as { theme: { id: string } }).theme.id
    expect(t1).not.toBe(t2)
    await api("PUT", `/api/admin/screens/${s1.id}`, { themeId: before1 }, cookie)
    await api("PUT", `/api/admin/screens/${s2.id}`, { themeId: before2 }, cookie)
  })

  it("rechaza un tema inexistente y no filtra tokenHash en la respuesta", async () => {
    if (!cookie || screens.length === 0) return
    const screen = screens[0]
    const bad = await api("PUT", `/api/admin/screens/${screen.id}`, { themeId: "no-existe-xyz" }, cookie)
    expect(bad.status).toBe(400)
    expect((bad.data as { field?: string }).field).toBe("themeId")

    const ok = await api("PUT", `/api/admin/screens/${screen.id}`, { volume: 70 }, cookie)
    expect(ok.status).toBe(200)
    expect(JSON.stringify(ok.data)).not.toContain("tokenHash")
    await api("PUT", `/api/admin/screens/${screen.id}`, { volume: 80 }, cookie)
  })

  it("el token de pairing identifica a UNA pantalla y respeta ETag", async () => {
    if (!cookie || screens.length === 0) return
    const screen = screens[0]
    const tok = await api("POST", `/api/admin/screens/${screen.id}/token`, undefined, cookie)
    if (tok.status !== 200) return // pairing legacy deshabilitado en este entorno
    const token = (tok.data as { token: string }).token
    const get = (etag?: string) =>
      fetch(`${APP_URL}/api/screen/config`, {
        headers: { "x-screen-token": token, "x-screen-code": screen.code, ...(etag ? { "If-None-Match": etag } : {}) },
      })
    const a = await get()
    expect(a.status).toBe(200)
    const body = (await a.json()) as { screen: { id: string } }
    expect(body.screen.id).toBe(screen.id)
    const etag = a.headers.get("etag")!
    const b = await get(etag)
    expect(b.status).toBe(304)
    const wrong = await fetch(`${APP_URL}/api/screen/config`, {
      headers: { "x-screen-token": "token-invalido", "x-screen-code": screen.code },
    })
    expect(wrong.status).toBe(401)
  })

  it("vídeo por pantalla: fuente propia, token renovable y revocación inmediata", async () => {
    if (!cookie || screens.length < 2) return
    const [s1, s2] = screens

    // Dos fuentes RTMP independientes, cada una con SU clave
    const srcA = await api(
      "POST",
      "/api/admin/stream-sources",
      { name: `IT OBS A ${Date.now()}`, type: "rtmp_local", streamKey: "ignorada" },
      cookie
    )
    if (srcA.status === 403) return // licencia sin multipantalla en este entorno
    expect(srcA.status).toBe(201)
    const sourceA = (srcA.data as { item: { id: string }; streamKey: string }).item
    const keyA = (srcA.data as { streamKey: string }).streamKey
    const srcB = await api(
      "POST",
      "/api/admin/stream-sources",
      { name: `IT OBS B ${Date.now()}`, type: "rtmp_local" },
      cookie
    )
    const sourceB = (srcB.data as { item: { id: string } }).item

    // Asignación distinta por pantalla (override, no global)
    expect((await api("PUT", `/api/admin/screens/${s1.id}`, { streamSourceId: sourceA.id }, cookie)).status).toBe(200)
    expect((await api("PUT", `/api/admin/screens/${s2.id}`, { streamSourceId: sourceB.id }, cookie)).status).toBe(200)

    const cfg1 = (await api("GET", `/api/screen/config?screenId=${s1.id}`, undefined, cookie)).data as {
      stream: { id: string; playbackUrl: string; tokenExpiresAt: number } | null
    }
    const cfg2 = (await api("GET", `/api/screen/config?screenId=${s2.id}`, undefined, cookie)).data as {
      stream: { id: string } | null
    }
    expect(cfg1.stream?.id).toBe(sourceA.id)
    expect(cfg2.stream?.id).toBe(sourceB.id)

    // La clave RTMP nunca sale del servidor
    const raw = JSON.stringify([cfg1, cfg2])
    expect(raw).not.toContain(keyA)
    expect(cfg1.stream?.playbackUrl).toMatch(/^\/api\/stream\/source\/.+\/live\.flv\?t=/)
    expect(cfg1.stream!.tokenExpiresAt).toBeGreaterThan(Date.now())

    // Renovación: sin identidad de pantalla → 401
    expect((await fetch(`${APP_URL}/api/screen/stream-token`)).status).toBe(401)

    // Con la identidad de la pantalla 1 → URL nueva, pero mismo descriptor
    const tok = await api("POST", `/api/admin/screens/${s1.id}/token`, undefined, cookie)
    if (tok.status === 200) {
      const screenToken = (tok.data as { token: string }).token
      const hdr = { "x-screen-token": screenToken, "x-screen-code": s1.code }
      const renew = await fetch(`${APP_URL}/api/screen/stream-token`, { headers: hdr })
      expect(renew.status).toBe(200)
      const renewed = (await renew.json()) as { sourceId: string; playbackUrl: string; tokenExpiresAt: number }
      expect(renewed.sourceId).toBe(sourceA.id)
      expect(renewed.playbackUrl).toContain(`/api/stream/source/${sourceA.id}/live.flv?t=`)

      // El proxy FLV revalida el derecho en CADA petición: tras revocar la
      // asignación el acceso con el MISMO token pasa a 403 (no 200).
      const flvUrl = `${APP_URL}${renewed.playbackUrl}`
      await api("PUT", `/api/admin/screens/${s1.id}`, { streamSourceId: null }, cookie)
      const revoked = await fetch(flvUrl, { headers: { "x-screen-token": screenToken } })
      expect(revoked.status).toBe(403)
      expect((await fetch(`${APP_URL}/api/screen/stream-token`, { headers: hdr })).status).toBe(404)
    }

    // Limpieza (no afecta a la fuente B, que sigue asignada e intacta)
    await api("PUT", `/api/admin/screens/${s1.id}`, { streamSourceId: null }, cookie)
    await api("PUT", `/api/admin/screens/${s2.id}`, { streamSourceId: null }, cookie)
    expect((await api("DELETE", `/api/admin/stream-sources/${sourceA.id}`, undefined, cookie)).status).toBeLessThan(300)
    expect((await api("DELETE", `/api/admin/stream-sources/${sourceB.id}`, undefined, cookie)).status).toBeLessThan(300)
  })
})

if (!SERVER_UP) {
  describe("publicación por pantalla (integración)", () => {
    it.skip(`servidor no disponible en ${APP_URL} — integración OMITIDA`, () => {})
  })
}
