/**
 * ViewLBA — Resolución de rutas con LÍMITE DE DIRECTORIO real.
 *
 * `startsWith()` sobre cadenas es insuficiente: `/srv/media-evil` "empieza por"
 * `/srv/media` y un enlace simbólico dentro del directorio puede apuntar fuera
 * de él. Aquí se resuelve el path y se comparan componentes reales del sistema
 * de archivos (`realpath`), de modo que un symlink que salga del directorio
 * autorizado se rechaza.
 */
import { realpathSync } from "fs"
import { realpath } from "fs/promises"
import path from "path"

/** ¿`child` está DENTRO de `parent` (o es el propio `parent`)? Compara paths ya resueltos. */
export function isInsideDir(parent: string, child: string): boolean {
  const rel = path.relative(parent, child)
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))
}

/**
 * Resuelve `relative` bajo `root` y devuelve la ruta REAL solo si queda dentro
 * de `root` (incluido el caso de symlinks). Devuelve null en cualquier otro
 * caso: traversal, ruta absoluta, enlace que sale del directorio, o inexistente.
 */
export async function resolveWithinDir(root: string, relative: string): Promise<string | null> {
  if (!relative || relative.includes("\0")) return null
  const base = path.resolve(root)
  const candidate = path.resolve(base, relative)
  if (!isInsideDir(base, candidate)) return null
  const [realBase, realCandidate] = await Promise.all([
    realpath(base).catch(() => null),
    realpath(candidate).catch(() => null),
  ])
  if (!realBase || !realCandidate) return null
  return isInsideDir(realBase, realCandidate) ? realCandidate : null
}

/** Variante síncrona (rutas de assets que se sirven con fs sync). */
export function resolveWithinDirSync(root: string, relative: string): string | null {
  if (!relative || relative.includes("\0")) return null
  const base = path.resolve(root)
  const candidate = path.resolve(base, relative)
  if (!isInsideDir(base, candidate)) return null
  try {
    const realBase = realpathSync(base)
    const realCandidate = realpathSync(candidate)
    return isInsideDir(realBase, realCandidate) ? realCandidate : null
  } catch {
    return null
  }
}
