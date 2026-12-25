/**
 * ViewLBA — Endpoints INTERNOS de los mini-servicios (solo localhost).
 *
 * Antes cada ruta repetía `http://127.0.0.1:8100` / `:3004`. Si el operador
 * cambiaba de puerto (instalador, CT con puertos ocupados), el panel seguía
 * hablando al puerto viejo. Aquí hay una única resolución, por variable de
 * entorno, con los valores por defecto históricos.
 */

export function streamControlBase(): string {
  const explicit = process.env.STREAM_CONTROL_URL
  if (explicit) return explicit.replace(/\/+$/, "")
  return `http://127.0.0.1:${process.env.STREAM_CONTROL_PORT ?? 8100}`
}

export function streamControlUrl(pathname: string): string {
  return `${streamControlBase()}${pathname}`
}

export function realtimeInternalBase(): string {
  const explicit = process.env.REALTIME_INTERNAL_URL
  if (explicit) return explicit.replace(/\/+$/, "")
  return `http://127.0.0.1:${process.env.REALTIME_INTERNAL_PORT ?? 3004}`
}

export function realtimeInternalUrl(pathname: string): string {
  return `${realtimeInternalBase()}${pathname}`
}
