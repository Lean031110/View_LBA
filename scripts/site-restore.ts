/**
 * ViewLBA — Restauración COMPLETA del sitio (DB + medios + temas).
 *
 *   bun scripts/site-restore.ts --file <backup.tar.gz> --confirm
 *
 * Verifica el SHA-256 del archivo (si existe .sha256), el manifiesto y la
 * integridad de la DB restaurada. Guarda una copia pre-restore de la DB.
 * DETÉN la app antes de restaurar (systemctl stop viewlba-app viewlba-realtime viewlba-stream).
 */
import { createHash } from "crypto"
import { createReadStream, existsSync } from "fs"
import { mkdir, readFile, rm, cp, stat } from "fs/promises"
import { spawnSync } from "child_process"
import path from "path"
import { restoreBackup } from "../src/lib/backup"
import { resolveMediaDir } from "../src/lib/media"
import { resolveThemeDir, purgeInvalidThemes } from "../src/lib/themes"

function arg(name: string): string | null {
  const i = process.argv.indexOf(name)
  return i >= 0 ? (process.argv[i + 1] ?? null) : null
}

async function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256")
    createReadStream(file)
      .on("data", (c) => h.update(c))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject)
  })
}

const file = arg("--file")
const confirm = process.argv.includes("--confirm")
if (!file || !existsSync(file)) {
  console.error("Uso: bun scripts/site-restore.ts --file <backup.tar.gz> --confirm")
  process.exit(1)
}
if (!confirm) {
  console.error("⚠ Restaurar REEMPLAZA DB, medios y temas activos. Añade --confirm.")
  process.exit(1)
}

// 1) Verificar checksum si está disponible
const shaFile = `${file}.sha256`
if (existsSync(shaFile)) {
  const expected = (await readFile(shaFile, "utf8")).trim().split(/\s+/)[0]
  const actual = await sha256File(file)
  if (expected !== actual) {
    console.error("✗ SHA-256 no coincide: archivo corrupto o alterado")
    process.exit(1)
  }
  console.log("✓ SHA-256 verificado")
}

// 2) Extraer a un directorio temporal
const work = path.join(path.dirname(path.resolve(file)), `.restore-${Date.now()}`)
await mkdir(work, { recursive: true })
const tar = spawnSync("tar", ["-xzf", file, "-C", work], { stdio: "inherit" })
if (tar.status !== 0) {
  console.error("✗ No se pudo extraer el backup")
  process.exit(1)
}

const manifestPath = path.join(work, "manifest.json")
if (!existsSync(manifestPath)) {
  console.error("✗ Falta manifest.json: no es un backup de ViewLBA")
  process.exit(1)
}
const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
  format: string
  db: { file: string; sha256: string }
}
if (manifest.format !== "viewlba-site-backup/1") {
  console.error("✗ Formato de backup no soportado:", manifest.format)
  process.exit(1)
}

const dbFile = path.join(work, manifest.db.file)
const actualDbSha = await sha256File(dbFile)
if (actualDbSha !== manifest.db.sha256) {
  console.error("✗ La DB del backup no coincide con el manifiesto")
  process.exit(1)
}

// 3) Restaurar DB (guarda copia pre-restore)
const r = await restoreBackup(dbFile)
if (!r.ok) {
  console.error("✗ Restauración de DB falló:", r.error)
  process.exit(1)
}
console.log("✓ DB restaurada e íntegra")

// 4) Medios y temas
const mediaTarget = resolveMediaDir()
const themesTarget = path.join(resolveThemeDir(), "imported")
for (const [dir, target] of [
  [path.join(work, "media"), mediaTarget],
  [path.join(work, "themes"), themesTarget],
] as const) {
  if (!existsSync(dir)) continue
  await mkdir(target, { recursive: true })
  await cp(dir, target, { recursive: true, force: true })
  console.log(`✓ Restaurado ${path.basename(dir)} → ${target}`)
}
const purged = await purgeInvalidThemes().catch(() => [] as string[])
const purgedCount = Array.isArray(purged) ? purged.length : 0
await rm(work, { recursive: true, force: true })

console.log(`✓ Restauración COMPLETA desde ${file}`)
console.log(`  Temas inválidos purgados: ${purgedCount}`)
console.log("  Arranca los servicios: systemctl start viewlba-app viewlba-realtime viewlba-stream")
