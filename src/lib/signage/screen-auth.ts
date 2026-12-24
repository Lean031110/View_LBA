/**
 * ViewLBA — Identidad de pantalla para la API del player.
 *
 * La pantalla se autentica con su token de pairing (secreto de 32 chars que
 * solo ella posee; en DB únicamente vive sha256). NUNCA se acepta un screenId
 * arbitrario del cliente para autorizar datos: la identidad se deriva del
 * token. Un admin autenticado puede pedir la previsualización de una pantalla
 * (modo preview) sin suplantarla.
 */
import { createHash, timingSafeEqual } from "crypto"
import type { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { getSessionUser } from "@/lib/auth"

export const SCREEN_TOKEN_HEADER = "x-screen-token"
export const SCREEN_CODE_HEADER = "x-screen-code"

export function hashScreenToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
  } catch {
    return false
  }
}

export interface AuthenticatedScreen {
  id: string
  code: string
  name: string
  groupId: string | null
  channelId: string | null
  tokenHash: string
}

/**
 * Autentica una pantalla por header `x-screen-token` (+ `x-screen-code`
 * opcional para localizarla sin escanear la tabla). Devuelve null si el token
 * falta, la pantalla no existe, está inactiva o el hash no coincide.
 */
export async function authenticateScreenRequest(req: NextRequest): Promise<AuthenticatedScreen | null> {
  const token = (req.headers.get(SCREEN_TOKEN_HEADER) ?? "").trim()
  if (!token || token.length < 16 || token.length > 128) return null
  const code = (req.headers.get(SCREEN_CODE_HEADER) ?? "").trim()

  const screen = code
    ? await db.screen.findUnique({
        where: { code },
        select: { id: true, code: true, name: true, groupId: true, channelId: true, tokenHash: true, active: true },
      })
    : await db.screen.findFirst({
        where: { tokenHash: hashScreenToken(token) },
        select: { id: true, code: true, name: true, groupId: true, channelId: true, tokenHash: true, active: true },
      })

  if (!screen || !screen.active || !screen.tokenHash) return null
  if (!safeEqualHex(screen.tokenHash, hashScreenToken(token))) return null
  return {
    id: screen.id,
    code: screen.code,
    name: screen.name,
    groupId: screen.groupId,
    channelId: screen.channelId,
    tokenHash: screen.tokenHash,
  }
}

/** ¿La petición la hace un admin autenticado? (solo para preview controlado) */
export async function isAdminRequest(): Promise<boolean> {
  const user = await getSessionUser().catch(() => null)
  return !!user && user.role === "ADMIN"
}
