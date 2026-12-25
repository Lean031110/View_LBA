"use client"

/** Helpers de API para el panel de administración. */
export async function api<T = unknown>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(opts?.headers ?? {}) },
    cache: "no-store",
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Error ${res.status}`)
  }
  return data as T
}

export const getJSON = <T,>(path: string) => api<T>(path)
export const postJSON = <T,>(path: string, body: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body) })
export const putJSON = <T,>(path: string, body: unknown) => api<T>(path, { method: "PUT", body: JSON.stringify(body) })
export const patchJSON = <T,>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body: JSON.stringify(body) })
export const deleteJSON = <T,>(path: string) => api<T>(path, { method: "DELETE" })

/** Sube un archivo y devuelve la URL pública */
export async function uploadFile(file: File): Promise<string> {
  const form = new FormData()
  form.append("file", file)
  const res = await fetch("/api/upload", { method: "POST", body: form })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || "Error subiendo archivo")
  return (data as { url: string }).url
}

/** Sube un archivo y devuelve la URL pública + el asset registrado (si lo hay). */
export async function uploadAsset(
  file: File
): Promise<{ url: string; name: string; assetId?: string; thumbnailUrl?: string | null; deduplicated?: boolean }> {
  const form = new FormData()
  form.append("file", file)
  const res = await fetch("/api/upload", { method: "POST", body: form })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || "Error subiendo archivo")
  const d = data as { url: string; name: string; asset?: { id: string; thumbnailUrl?: string | null }; deduplicated?: boolean }
  return { url: d.url, name: d.name, assetId: d.asset?.id, thumbnailUrl: d.asset?.thumbnailUrl ?? null, deduplicated: d.deduplicated }
}
