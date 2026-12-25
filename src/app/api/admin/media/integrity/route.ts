
import { NextRequest, NextResponse } from "next/server"
import { readdir, stat } from "fs/promises"
import path from "path"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { resolveMediaDir } from "@/lib/media"

/**
 * GET /api/admin/media/integrity — informe de integridad:
 *  · assets en DB cuyo archivo falta en disco (status → missing si ?fix=1)
 *  · archivos en disco sin fila en la biblioteca (huérfanos, solo informe)
 *  · thumbs declaradas que faltan
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth("ADMIN")
  if (isNextResponse(auth)) return auth
  const fix = new URL(req.url).searchParams.get("fix") === "1"
  const mediaDir = path.resolve(resolveMediaDir())

  const assets = await db.mediaAsset.findMany({ select: { id: true, name: true, storageKey: true, thumbnailKey: true, status: true } })
  const missing: { id: string; name: string; storageKey: string }[] = []
  const missingThumbs: { id: string; name: string }[] = []
  const known = new Set<string>()

  for (const a of assets) {
    known.add(a.storageKey)
    if (a.thumbnailKey) known.add(a.thumbnailKey)
    const info = await stat(path.resolve(mediaDir, a.storageKey)).catch(() => null)
    if (!info?.isFile()) {
      missing.push({ id: a.id, name: a.name, storageKey: a.storageKey })
      if (fix) await db.mediaAsset.update({ where: { id: a.id }, data: { status: "missing" } }).catch(() => {})
    }
    if (a.thumbnailKey) {
      const t = await stat(path.resolve(mediaDir, a.thumbnailKey)).catch(() => null)
      if (!t?.isFile()) missingThumbs.push({ id: a.id, name: a.name })
    }
  }

  const orphans: string[] = []
  const walk = async (dir: string, prefix = "") => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (e.name === "thumbs") continue
        await walk(path.join(dir, e.name), rel)
      } else if (!known.has(rel)) {
        orphans.push(rel)
      }
    }
  }
  await walk(mediaDir)

  if (fix) {
    await logAction(auth, "MEDIA_INTEGRITY_FIX", "media", `${missing.length} medios marcados missing`, {
      resource: "media",
      meta: { missing: missing.length, orphans: orphans.length },
    })
  }
  return NextResponse.json({
    ok: true,
    assets: assets.length,
    missing,
    missingThumbs,
    orphans,
    fixed: fix ? missing.length : 0,
  })
}
