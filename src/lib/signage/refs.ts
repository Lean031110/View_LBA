/**
 * Verificación de referencias editoriales (tema/layout/playlist/fuente).
 *
 * Las APIs admin validan FORMATO en `validate`; aquí se comprueba que el id
 * exista de verdad para no guardar asignaciones rotas (la TV caería al tema
 * por defecto y el panel mostraría una selección fantasma).
 */
import { db } from "@/lib/db"
import { findBuiltin } from "@/lib/themes"

export async function themeExists(themeId: string): Promise<boolean> {
  if (findBuiltin(themeId)) return true
  const row = await db.theme.findUnique({ where: { themeId }, select: { themeId: true } })
  return Boolean(row)
}

export async function themeRefError(themeId: string | null | undefined): Promise<string | null> {
  if (!themeId) return null
  return (await themeExists(themeId)) ? null : "El tema no existe"
}
