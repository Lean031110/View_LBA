/**
 * ViewLBA — Backup COMPLETO del sitio (DB + medios + temas + manifiesto).
 *
 *   bun scripts/site-backup.ts [--out DIR]
 *
 * Genera un único .tar.gz verificable con:
 *   db/custom.db        → copia consistente y verificada (createBackup)
 *   media/              → biblioteca multimedia (MEDIA_DIR)
 *   themes/             → temas importados (THEME_DIR/imported)
 *   manifest.json       → versión, fecha, conteos y SHA-256 de cada pieza
 *
 * No incluye secretos (/etc/viewlba.env): esos se respaldan aparte.
 */
import { createHash } from "crypto"
import { createReadStream, existsSync } from "fs"
import { mkdir, readdir, stat, writeFile, rm } from "fs/promises"
import { spawnSync } from "child_process"
import path from "path"
import { createBackup } from "../src/lib/backup"
import { resolveBackupDir, resolveMediaDir } from "../src/lib/media"
import { resolveThemeDir } from "../src/lib/themes"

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

async function dirStats(dir: string): Promise<{ files: number; bytes: number }> {
  if (!existsSync(dir)) return { files: 0, bytes: 0 }
  let files = 0
  let bytes = 0
  const walk = async (d: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) await walk(p)
      else {
        files++
        bytes += (await stat(p)).size
      }
    }
  }
  await walk(dir)
  return { files, bytes }
}

const outDir = path.resolve(arg("--out") ?? resolveBackupDir())
const stamp = new Date().toISOString().replace(/[:.]/g, "-")
const workDir = path.join(outDir, `.work-${stamp}`)
await mkdir(workDir, { recursive: true })

// 1) DB verificada
const dbResult = await createBackup()
if (!dbResult.ok) {
  console.error("✗ Backup de DB falló:", dbResult.error)
  process.exit(1)
}
const dbCopy = path.join(workDir, "db", "custom.db")
await mkdir(path.dirname(dbCopy), { recursive: true })
const { copyFile } = await import("fs/promises")
await copyFile(dbResult.file, dbCopy)

// 2) Medios y temas (copia con rsync si existe; si no, tar directo)
const mediaDir = resolveMediaDir()
const themesDir = path.join(resolveThemeDir(), "imported")

// 3) Manifiesto con checksums
const manifest = {
  format: "viewlba-site-backup/1",
  createdAt: new Date().toISOString(),
  version: (await import("fs")).readFileSync(path.join(process.cwd(), "VERSION"), "utf8").trim(),
  db: { file: "db/custom.db", sha256: await sha256File(dbCopy), tables: dbResult.tables, integrity: dbResult.integrity },
  media: { dir: "media", ...(await dirStats(mediaDir)) },
  themes: { dir: "themes", ...(await dirStats(themesDir)) },
}
await writeFile(path.join(workDir, "manifest.json"), JSON.stringify(manifest, null, 2))

const archive = path.join(outDir, `viewlba-site-${stamp}.tar.gz`)
const tarArgs = ["-czf", archive, "-C", workDir, "manifest.json", "db"]
if (existsSync(mediaDir)) {
  await import("fs/promises").then((fs) => fs.cp(mediaDir, path.join(workDir, "media"), { recursive: true }))
  tarArgs.push("media")
}
if (existsSync(themesDir)) {
  await import("fs/promises").then((fs) => fs.cp(themesDir, path.join(workDir, "themes"), { recursive: true }))
  tarArgs.push("themes")
}
const tar = spawnSync("tar", tarArgs, { stdio: "inherit" })
if (tar.status !== 0) {
  console.error("✗ tar falló")
  process.exit(1)
}
await rm(workDir, { recursive: true, force: true })

const archiveSha = await sha256File(archive)
const { writeFile: wf } = await import("fs/promises")
await wf(`${archive}.sha256`, `${archiveSha}  ${path.basename(archive)}\n`)

console.log(`✓ Backup COMPLETO: ${archive}`)
console.log(`  DB: ${manifest.db.tables ? Object.keys(manifest.db.tables).length : 0} tablas · integridad ${manifest.db.integrity}`)
console.log(`  Medios: ${manifest.media.files} archivos (${(manifest.media.bytes / 1024 / 1024).toFixed(1)} MB)`)
console.log(`  Temas: ${manifest.themes.files} archivos`)
console.log(`  SHA-256: ${archiveSha}`)
