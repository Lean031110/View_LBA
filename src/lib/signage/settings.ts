/**
 * ViewLBA — Proyección SEGURA de Settings para las pantallas.
 *
 * Fuente ÚNICA del objeto público: /api/content y /api/screen/config usan
 * esta función. Aquí se garantiza que streamKey, streamServer y cualquier
 * secreto NUNCA se serialicen hacia el navegador/TV.
 */
import type { PublicSettings } from "@/lib/types"

export interface SettingsRowLike {
  restaurantName?: string | null
  logoUrl?: string | null
  logoSize?: string | null
  logoPosition?: string | null
  clockFormat?: string | null
  showDate?: boolean | null
  showSeconds?: boolean | null
  showDay?: boolean | null
  timezone?: string | null
  language?: string | null
  streamEnabled?: boolean | null
  streamSource?: string | null
  streamUrl?: string | null
  streamProtocol?: string | null
  autoplay?: boolean | null
  fallbackType?: string | null
  fallbackMessage?: string | null
  fallbackImageUrl?: string | null
  fallbackVideoUrl?: string | null
  audioVolume?: number | null
  audioMuted?: boolean | null
  audioDeviceId?: string | null
  tickerEnabled?: boolean | null
  tickerSpeed?: number | null
  tickerPaused?: boolean | null
  primaryColor?: string | null
  accentColor?: string | null
  bgColor?: string | null
  surfaceColor?: string | null
  fontScale?: number | null
  streamRatio?: number | null
  animationsEnabled?: boolean | null
  animationSpeed?: number | null
  showPromotions?: boolean | null
  showDish?: boolean | null
  showSocials?: boolean | null
  showSchedule?: boolean | null
  showTicker?: boolean | null
}

/** Proyección pública con defaults seguros. NO incluye secretos por diseño. */
export function toPublicSettings(s: SettingsRowLike | null | undefined): PublicSettings {
  return {
    restaurantName: s?.restaurantName ?? "Restaurante",
    logoUrl: s?.logoUrl ?? null,
    logoSize: s?.logoSize ?? "md",
    logoPosition: s?.logoPosition ?? "right",
    clockFormat: s?.clockFormat ?? "12",
    showDate: s?.showDate ?? true,
    showSeconds: s?.showSeconds ?? false,
    showDay: s?.showDay ?? true,
    timezone: s?.timezone ?? "America/Havana",
    language: s?.language ?? "es",
    streamEnabled: s?.streamEnabled ?? true,
    streamSource: s?.streamSource ?? "external",
    streamUrl: s?.streamUrl ?? "",
    streamProtocol: s?.streamProtocol ?? "hls",
    autoplay: s?.autoplay ?? true,
    fallbackType: s?.fallbackType ?? "message",
    fallbackMessage: s?.fallbackMessage ?? "LA TRANSMISIÓN SE REANUDARÁ EN BREVE",
    fallbackImageUrl: s?.fallbackImageUrl ?? null,
    fallbackVideoUrl: s?.fallbackVideoUrl ?? null,
    audioVolume: s?.audioVolume ?? 80,
    audioMuted: s?.audioMuted ?? true,
    audioDeviceId: s?.audioDeviceId ?? null,
    tickerEnabled: s?.tickerEnabled ?? true,
    tickerSpeed: s?.tickerSpeed ?? 55,
    tickerPaused: s?.tickerPaused ?? false,
    primaryColor: s?.primaryColor ?? "#f5a623",
    accentColor: s?.accentColor ?? "#e8452c",
    bgColor: s?.bgColor ?? "#0b0b0f",
    surfaceColor: s?.surfaceColor ?? "#15151b",
    fontScale: s?.fontScale ?? 1,
    streamRatio: s?.streamRatio ?? 0.5,
    animationsEnabled: s?.animationsEnabled ?? true,
    animationSpeed: s?.animationSpeed ?? 1,
    showPromotions: s?.showPromotions ?? true,
    showDish: s?.showDish ?? true,
    showSocials: s?.showSocials ?? true,
    showSchedule: s?.showSchedule ?? true,
    showTicker: s?.showTicker ?? true,
  }
}
