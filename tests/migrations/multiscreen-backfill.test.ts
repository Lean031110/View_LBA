/**
 * TESTS — MIGRACIÓN NO DESTRUCTIVA a multipantalla (§2.7).
 *
 * Simula una instalación REAL anterior a v3.3: se aplican las migraciones
 * históricas una a una, se siembran datos (Settings con volumen/silencio/ticker
 * elegidos por el cliente, pantallas emparejadas con su token, tema activo) y
 * después se aplican las migraciones de multipantalla.
 *
 * Verifica que:
 *   · la pantalla conserva id, código, pairing (tokenHash) y lastSeenAt;
 *   · recibe el canal Default y NO pierde su configuración;
 *   · las preferencias globales (volumen/silencio/ticker) NO se sustituyen por
 *     los valores de fábrica del canal;
 *   · el tema activo y los ajustes siguen intactos;
 *   · repetir la migración correctiva es idempotente y no pisa ajustes propios.
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { Database } from "bun:sqlite"

const ROOT = resolve(import.meta.dir, "../..")
const MIGRATIONS = join(ROOT, "prisma", "migrations")
const MULTISCREEN = "20261224013620_multiscreen_engine"
const CORRECTIVE = "20261224120000_channel_default_inherits_settings"

let tmpDir = ""
let db: Database

function apply(name: string) {
  db.exec(readFileSync(join(MIGRATIONS, name, "migration.sql"), "utf8"))
}

function allMigrations(): string[] {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
}

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "viewlba-migration-"))
  db = new Database(join(tmpDir, "legacy.db"))

  // 1) Estado histórico: todo menos las migraciones de multipantalla
  for (const name of allMigrations()) {
    if (name === MULTISCREEN || name === CORRECTIVE) continue
    apply(name)
  }

  // 2) Datos del cliente en la instalación antigua
  db.exec(`
    INSERT INTO "Settings" ("id","audioVolume","audioMuted","tickerEnabled","activeThemeId","updatedAt")
    VALUES ('main', 35, 0, 0, 'classic', CURRENT_TIMESTAMP);
    INSERT INTO "Screen" ("id","code","name","location","active","tokenHash","lastSeenAt","metadata","updatedAt")
    VALUES ('screen-1','TV-SALON','TV Salón','Salón',1,'hash-pairing-1','2026-12-01 10:00:00','{"v":1}',CURRENT_TIMESTAMP);
    INSERT INTO "Screen" ("id","code","name","active","tokenHash","updatedAt")
    VALUES ('screen-2','TV-BARRA','TV Barra',1,'hash-pairing-2',CURRENT_TIMESTAMP);
  `)

  // 3) Migraciones de multipantalla (motor + corrección de precedencia)
  apply(MULTISCREEN)
  apply(CORRECTIVE)
})

afterAll(() => {
  db?.close()
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true })
})

describe("migración a multipantalla", () => {
  it("crea el canal Default y asigna las pantallas existentes", () => {
    const screens = db.query('SELECT id, "channelId" c FROM "Screen" ORDER BY id').all() as { id: string; c: string }[]
    expect(screens).toHaveLength(2)
    const channel = db.query('SELECT id, slug FROM "Channel" WHERE slug = ?').get("default") as { id: string; slug: string }
    expect(channel.id).toBe("channel-default")
    for (const s of screens) expect(s.c).toBe("channel-default")
  })

  it("conserva pairing, metadatos y lastSeenAt de cada pantalla", () => {
    const s1 = db.query('SELECT * FROM "Screen" WHERE id = ?').get("screen-1") as Record<string, unknown>
    expect(s1.tokenHash).toBe("hash-pairing-1")
    expect(s1.metadata).toBe('{"v":1}')
    expect(String(s1.lastSeenAt)).toContain("2026-12-01")
    const s2 = db.query('SELECT * FROM "Screen" WHERE id = ?').get("screen-2") as Record<string, unknown>
    expect(s2.tokenHash).toBe("hash-pairing-2")
  })

  it("NO sustituye las preferencias globales del cliente por las de fábrica del canal", () => {
    const settings = db.query('SELECT * FROM "Settings" WHERE id = ?').get("main") as Record<string, unknown>
    expect(settings.audioVolume).toBe(35)
    expect(settings.audioMuted).toBe(0)
    expect(settings.tickerEnabled).toBe(0)
    expect(settings.activeThemeId).toBe("classic")

    const channel = db.query('SELECT * FROM "Channel" WHERE id = ?').get("channel-default") as Record<string, unknown>
    expect(channel.volume).toBe(35)
    expect(channel.muted).toBe(0)
    expect(channel.tickerEnabled).toBe(0)
  })

  it("no pisa una configuración de canal ya personalizada (idempotencia segura)", () => {
    db.exec('UPDATE "Channel" SET "volume" = 60, "muted" = 0, "tickerEnabled" = 1 WHERE "id" = \'channel-default\'')
    apply(CORRECTIVE)
    const channel = db.query('SELECT * FROM "Channel" WHERE id = ?').get("channel-default") as Record<string, unknown>
    expect(channel.volume).toBe(60)
    expect(channel.muted).toBe(0)
    expect(channel.tickerEnabled).toBe(1)
  })

  it("deja las pantallas sin overrides inventados (heredan del canal)", () => {
    const s1 = db
      .query('SELECT "themeId","layoutId","playlistId","streamSourceId" FROM "Screen" WHERE id = ?')
      .get("screen-1") as Record<string, unknown>
    expect(s1.themeId).toBeNull()
    expect(s1.layoutId).toBeNull()
    expect(s1.playlistId).toBeNull()
    expect(s1.streamSourceId).toBeNull()
  })
})
