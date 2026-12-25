/**
 * TESTS — Resolución de rutas con límite de DIRECTORIO real (seguridad §2.8).
 *
 * Regresión de los dos fallos encontrados en la auditoría:
 *   1. `startsWith()` sin separador aceptaba `/media-evil` como si estuviera
 *      dentro de `/media`.
 *   2. Un enlace simbólico dentro del directorio autorizado permitía leer
 *      cualquier archivo del sistema.
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test"
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isInsideDir, resolveWithinDir, resolveWithinDirSync } from "@/lib/safe-path"

let root = ""
let outside = ""

beforeAll(() => {
  const base = mkdtempSync(join(tmpdir(), "viewlba-safepath-"))
  root = join(base, "media")
  outside = join(base, "media-evil")
  mkdirSync(root, { recursive: true })
  mkdirSync(outside, { recursive: true })
  mkdirSync(join(root, "sub"), { recursive: true })
  writeFileSync(join(root, "ok.mp4"), "ok")
  writeFileSync(join(root, "sub", "nested.png"), "nested")
  writeFileSync(join(outside, "secreto.txt"), "secreto")
  writeFileSync(join(base, "fuera.txt"), "fuera")
  symlinkSync(join(base, "fuera.txt"), join(root, "enlace-fuera.txt"))
  symlinkSync(join(root, "ok.mp4"), join(root, "enlace-dentro.mp4"))
})

afterAll(() => {
  if (root) rmSync(join(root, ".."), { recursive: true, force: true })
})

describe("isInsideDir", () => {
  it("acepta el propio directorio y sus descendientes", () => {
    expect(isInsideDir(root, root)).toBe(true)
    expect(isInsideDir(root, join(root, "a", "b"))).toBe(true)
  })

  it("rechaza hermanos que comparten prefijo de cadena", () => {
    expect(isInsideDir(root, join(outside, "secreto.txt"))).toBe(false)
    expect(isInsideDir(root, "..")).toBe(false)
  })
})

describe("resolveWithinDir", () => {
  it("devuelve la ruta real de un archivo legítimo", async () => {
    const p = await resolveWithinDir(root, "ok.mp4")
    expect(p?.endsWith("ok.mp4")).toBe(true)
    expect(await resolveWithinDir(root, "sub/nested.png")).not.toBeNull()
  })

  it("bloquea traversal con ..", async () => {
    expect(await resolveWithinDir(root, "../fuera.txt")).toBeNull()
    expect(await resolveWithinDir(root, "sub/../../fuera.txt")).toBeNull()
  })

  it("bloquea el directorio hermano con prefijo parecido (media-evil)", async () => {
    expect(await resolveWithinDir(root, "../media-evil/secreto.txt")).toBeNull()
  })

  it("bloquea rutas absolutas y bytes nulos", async () => {
    expect(await resolveWithinDir(root, "/etc/passwd")).toBeNull()
    expect(await resolveWithinDir(root, "ok.mp4\u0000.txt")).toBeNull()
  })

  it("bloquea un symlink que sale del directorio", async () => {
    expect(await resolveWithinDir(root, "enlace-fuera.txt")).toBeNull()
  })

  it("permite un symlink que apunta DENTRO del directorio", async () => {
    const p = await resolveWithinDir(root, "enlace-dentro.mp4")
    expect(p?.endsWith("ok.mp4")).toBe(true)
  })

  it("devuelve null si el archivo no existe", async () => {
    expect(await resolveWithinDir(root, "no-existe.mp4")).toBeNull()
  })
})

describe("resolveWithinDirSync", () => {
  it("aplica las mismas garantías en rutas síncronas", () => {
    expect(resolveWithinDirSync(root, "ok.mp4")).not.toBeNull()
    expect(resolveWithinDirSync(root, "../fuera.txt")).toBeNull()
    expect(resolveWithinDirSync(root, "enlace-fuera.txt")).toBeNull()
  })
})
