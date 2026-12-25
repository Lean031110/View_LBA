import { NextRequest, NextResponse } from "next/server"
import { createHash, randomBytes } from "crypto"
import { mkdir, stat, writeFile } from "fs/promises"
import path from "path"
import { requireAuth, isNextResponse } from "@/lib/auth"
import { db } from "@/lib/db"
import { logAction } from "@/lib/crud"
import { logError } from "@/lib/logger"
import {
  resolveMediaDir,
  validateUploadBuffer,
  mediaQuotaMB,
  dirSizeBytes,
  detectMediaType,
  isImageType,
  isVideoType,
} from "@/lib/media"

// FASE 10: límites por tipo + global; validación por MAGIC BYTES (no MIME);
// nombres generados por el servidor (jamás el filename del usuario); cuota.
// MULTIPANTALLA: límites CONFIGURABLES (MEDIA_MAX_IMAGE_MB / MEDIA_MAX_VIDEO_MB).
function envMb(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}
const MAX_IMAGE = envMb("MEDIA_MAX_IMAGE_MB", 15) * 1024 * 1024
const MAX_VIDEO = envMb("MEDIA_MAX_VIDEO_MB", 120) * 1024 * 1024

const ALLOWED_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "mp4", "webm", "ogg", "svg"])

export async function POST(req: NextRequest) {
  const auth = await requireAuth("OPERATOR")
  if (isNextResponse(auth)) return auth

  try {
    const form = await req.formData()
    const file = form.get("file") as File | null
    if (!file) return NextResponse.json({ error: "Archivo requerido" }, { status: 400 })

    // Extensión saneada (el nombre lo genera el servidor; jamás se usa el del usuario)
    const ext = (file.name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "")
    if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
      await logRejected(auth, file.name, `extensión .${ext || "(ninguna)"} no permitida`)
      return NextResponse.json({ error: "Formato no permitido (imágenes png/jpg/webp/gif o vídeos mp4/webm/ogg)" }, { status: 400 })
    }

    const buf = Buffer.from(await file.arrayBuffer())
    const limit = ext === "svg" || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext) ? MAX_IMAGE : MAX_VIDEO
    if (buf.length === 0 || buf.length > limit) {
      await logRejected(auth, file.name, `tamaño ${buf.length} fuera de límite ${limit}`)
      return NextResponse.json({ error: `Archivo demasiado grande (máx ${Math.round(limit / 1048576)} MB)` }, { status: 400 })
    }

    // FASE 10: validación REAL del contenido (magic bytes + coherencia con extensión)
    const decision = validateUploadBuffer(buf, ext, file.type)
    if (!decision.ok) {
      await logRejected(auth, file.name, decision.reason ?? "contenido inválido")
      return NextResponse.json({ error: decision.reason ?? "Contenido no válido" }, { status: 400 })
    }

    // Cuota global del almacenamiento de medios
    const mediaDir = resolveMediaDir()
    const currentBytes = await dirSizeBytes(mediaDir)
    const quotaBytes = mediaQuotaMB() * 1024 * 1024
    if (currentBytes + buf.length > quotaBytes) {
      await logRejected(auth, file.name, `cuota excedida (${Math.round(currentBytes / 1048576)}/${mediaQuotaMB()} MB)`)
      return NextResponse.json(
        { error: `Cuota de almacenamiento de medios excedida (${mediaQuotaMB()} MB). Elimina archivos antiguos o amplía MEDIA_MAX_TOTAL_MB.` },
        { status: 507 }
      )
    }

    // MULTIPANTALLA: deduplicación REAL por checksum (mismo archivo = mismo asset)
    const sha256 = createHash("sha256").update(buf).digest("hex")
    const existing = await db.mediaAsset.findUnique({ where: { sha256 } })
    if (existing && existing.status === "ready") {
      // Un restore de DB sin medios (o una limpieza manual) deja filas cuyo
      // archivo ya no existe: se re-escribe el mismo storageKey para no
      // devolver URLs 404 ni romper playlists que referencian el asset.
      const onDisk = await stat(path.join(mediaDir, existing.storageKey)).then((s) => s.isFile()).catch(() => false)
      if (!onDisk) {
        await mkdir(path.dirname(path.join(mediaDir, existing.storageKey)), { recursive: true })
        await writeFile(path.join(mediaDir, existing.storageKey), buf)
      }
      return NextResponse.json({
        ok: true,
        url: `/api/files/${existing.storageKey}`,
        name: existing.storageKey,
        type: existing.kind === "image" ? "image" : "video",
        asset: { id: existing.id, sha256, sizeBytes: existing.sizeBytes },
        deduplicated: true,
      })
    }

    const name = `${Date.now()}-${randomBytes(6).toString("hex")}.${ext}`
    await mkdir(mediaDir, { recursive: true })
    await writeFile(path.join(mediaDir, name), buf)

    const detected = detectMediaType(buf)
    const kind = detected && isVideoType(detected) ? "video" : detected && isImageType(detected) ? "image" : "document"
    const mimeType = file.type || (kind === "video" ? "video/mp4" : "image/png")

    // Metadatos reales + miniatura (best-effort: nunca bloquea la subida)
    let width: number | null = null
    let height: number | null = null
    let thumbnailKey: string | null = null
    if (kind === "image") {
      try {
        const sharp = (await import("sharp")).default
        const meta = await sharp(buf).metadata()
        width = meta.width ?? null
        height = meta.height ?? null
        const thumbDir = path.join(mediaDir, "thumbs")
        await mkdir(thumbDir, { recursive: true })
        thumbnailKey = `thumbs/${name}.webp`
        await sharp(buf).resize(480, 480, { fit: "inside", withoutEnlargement: true }).webp({ quality: 72 }).toFile(path.join(mediaDir, thumbnailKey))
      } catch {
        thumbnailKey = null
      }
    }

    const asset = await db.mediaAsset
      .create({
        data: {
          name: String(file.name || name).slice(0, 200),
          kind,
          mimeType,
          sizeBytes: buf.length,
          sha256,
          width,
          height,
          storageKey: name,
          thumbnailKey,
          status: "ready",
          createdBy: auth.uid,
        },
      })
      .catch(() => null)

    await logAction(auth, "UPLOAD_CREATED", "media", `${name} (${Math.round(buf.length / 1024)} KB, ${ext})`, {
      resource: "media",
      resourceId: asset?.id ?? name,
      meta: { bytes: buf.length, type: ext, sha256 },
    })

    return NextResponse.json({
      ok: true,
      url: `/api/files/${name}`,
      name,
      type: kind === "image" ? "image" : "video",
      asset: asset ? { id: asset.id, sha256, sizeBytes: asset.sizeBytes, width, height, thumbnailUrl: thumbnailKey ? `/api/files/${thumbnailKey}` : null } : null,
    })
  } catch (e) {
    logError("UPLOAD_FAILED", e, { resource: "media" })
    return NextResponse.json({ error: "Error subiendo archivo" }, { status: 500 })
  }
}

async function logRejected(auth: { uid: string; name: string }, filename: string, reason: string) {
  await logAction(auth, "UPLOAD_REJECTED", "media", `${String(filename).slice(0, 60)} → ${reason}`.slice(0, 200), {
    resource: "media",
    success: false,
    meta: { reason },
  })
}
