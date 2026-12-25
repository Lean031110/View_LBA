/**
 * TESTS — Autorización de la fuente de vídeo por pantalla (§2.5/§2.6).
 *
 * Regresión: el token firmado de reproducción dura 6 h. Antes de este módulo,
 * un token vigente seguía sirviendo aunque la pantalla se desactivara, se
 * revocara su pairing o se le reasignara la fuente: el proxy solo verificaba
 * firma + expiración (y ni siquiera el `screenId`).
 *
 * Entorno: DB SQLite temporal con migraciones REALES.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { execSync } from "node:child_process"
import { PrismaClient } from "@prisma/client"
import {
  resolveScreenStream,
  isScreenAuthorizedForSource,
  __setStreamAuthDbForTests,
} from "@/lib/signage/stream-auth"
import { verifyPlaybackToken } from "@/lib/signage/playback-token"

const ROOT = resolve(import.meta.dir, "..")
let tmpDir = ""
let db: PrismaClient

const SOURCE_A = "src-a"
const SOURCE_B = "src-b"

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), "viewlba-streamauth-"))
  const dbUrl = `file:${join(tmpDir, "auth.db")}`
  process.env.DATABASE_URL = dbUrl
  process.env.AUTH_SECRET = "sa-secret-0123456789abcdef0123456789"
  process.env.NODE_ENV = "test"
  execSync(`cd '${ROOT}' && DATABASE_URL='${dbUrl}' ./node_modules/.bin/prisma migrate deploy`, { stdio: "pipe" })
  db = new PrismaClient({ datasources: { db: { url: dbUrl } } })
  __setStreamAuthDbForTests(db)

  for (const [id, app] of [
    [SOURCE_A, "live"],
    [SOURCE_B, "live2"],
  ]) {
    await db.streamSource.create({
      data: { id, name: `Fuente ${id}`, type: "rtmp_local", active: true, app, streamKey: `clave-${id}` },
    })
  }
})

afterAll(async () => {
  __setStreamAuthDbForTests(null)
  await db?.$disconnect().catch(() => {})
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true })
})

beforeEach(async () => {
  await db.channel.deleteMany({})
  await db.screen.deleteMany({})
})

async function makeScreen(opts: { id: string; active?: boolean; paired?: boolean; sourceId?: string | null; channelSourceId?: string | null }) {
  const channel = await db.channel.create({
    data: { slug: `ch-${opts.id}`, name: `Canal ${opts.id}`, active: true, streamSourceId: opts.channelSourceId ?? null },
  })
  await db.screen.create({
    data: {
      id: opts.id,
      code: `TV-${opts.id}`,
      name: `TV ${opts.id}`,
      active: opts.active ?? true,
      tokenHash: opts.paired === false ? null : `hash-${opts.id}`,
      channelId: channel.id,
      streamSourceId: opts.sourceId ?? null,
    },
  })
}

describe("resolveScreenStream", () => {
  it("hereda la fuente del canal cuando la pantalla no tiene override", async () => {
    await makeScreen({ id: "s-canal", channelSourceId: SOURCE_A })
    const access = await resolveScreenStream("s-canal")
    expect(access?.sourceId).toBe(SOURCE_A)
  })

  it("el override de la pantalla gana al canal", async () => {
    await makeScreen({ id: "s-override", sourceId: SOURCE_B, channelSourceId: SOURCE_A })
    const access = await resolveScreenStream("s-override")
    expect(access?.sourceId).toBe(SOURCE_B)
  })

  it("devuelve null si no hay fuente asignada", async () => {
    await makeScreen({ id: "s-sin-fuente" })
    expect(await resolveScreenStream("s-sin-fuente")).toBeNull()
  })

  it("devuelve null si la pantalla está desactivada (token aún vigente)", async () => {
    await makeScreen({ id: "s-off", active: false, sourceId: SOURCE_A })
    expect(await resolveScreenStream("s-off")).toBeNull()
  })

  it("devuelve null si la pantalla perdió el pairing", async () => {
    await makeScreen({ id: "s-nopair", paired: false, sourceId: SOURCE_A })
    expect(await resolveScreenStream("s-nopair")).toBeNull()
  })

  it("devuelve null si la fuente está inactiva o sin clave", async () => {
    await makeScreen({ id: "s-a", sourceId: SOURCE_A })
    await db.streamSource.update({ where: { id: SOURCE_A }, data: { active: false } })
    expect(await resolveScreenStream("s-a")).toBeNull()
    await db.streamSource.update({ where: { id: SOURCE_A }, data: { active: true, streamKey: null } })
    expect(await resolveScreenStream("s-a")).toBeNull()
    await db.streamSource.update({ where: { id: SOURCE_A }, data: { streamKey: "clave-src-a" } })
  })

  it("la URL emitida lleva un token verificable de ESA pantalla y fuente", async () => {
    await makeScreen({ id: "s-token", sourceId: SOURCE_B })
    const access = await resolveScreenStream("s-token")
    expect(access).not.toBeNull()
    const token = new URL(`http://x${access!.playbackUrl}`).searchParams.get("t")
    const payload = verifyPlaybackToken(SOURCE_B, token)
    expect(payload?.screenId).toBe("s-token")
    expect(access!.tokenExpiresAt).toBeGreaterThan(Date.now())
  })
})

describe("isScreenAuthorizedForSource — aislamiento entre pantallas", () => {
  it("autoriza la fuente asignada y rechaza la de otra pantalla", async () => {
    await makeScreen({ id: "s1", sourceId: SOURCE_A })
    await makeScreen({ id: "s2", sourceId: SOURCE_B })
    expect(await isScreenAuthorizedForSource("s1", SOURCE_A)).toBe(true)
    expect(await isScreenAuthorizedForSource("s1", SOURCE_B)).toBe(false)
    expect(await isScreenAuthorizedForSource("s2", SOURCE_A)).toBe(false)
  })

  it("revocar la fuente de A no afecta a B", async () => {
    await makeScreen({ id: "sa", sourceId: SOURCE_A })
    await makeScreen({ id: "sb", sourceId: SOURCE_B })
    await db.screen.update({ where: { id: "sa" }, data: { streamSourceId: null } })
    expect(await isScreenAuthorizedForSource("sa", SOURCE_A)).toBe(false)
    expect(await isScreenAuthorizedForSource("sb", SOURCE_B)).toBe(true)
  })

  it("reasignar la fuente invalida el acceso antiguo de inmediato", async () => {
    await makeScreen({ id: "sx", sourceId: SOURCE_A })
    expect(await isScreenAuthorizedForSource("sx", SOURCE_A)).toBe(true)
    await db.screen.update({ where: { id: "sx" }, data: { streamSourceId: SOURCE_B } })
    expect(await isScreenAuthorizedForSource("sx", SOURCE_A)).toBe(false)
    expect(await isScreenAuthorizedForSource("sx", SOURCE_B)).toBe(true)
  })

  it("una pantalla inexistente nunca está autorizada", async () => {
    expect(await isScreenAuthorizedForSource("no-existe", SOURCE_A)).toBe(false)
  })
})
