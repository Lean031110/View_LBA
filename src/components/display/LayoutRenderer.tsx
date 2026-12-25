"use client"

import { Component, type ReactNode } from "react"
import type { ScreenBundle } from "@/lib/signage/types"
import type { PublicSettings } from "@/lib/types"
import type { StreamMetrics } from "./StreamPlayer"
import WidgetRenderer, { type WidgetContext } from "./WidgetRenderer"

/**
 * LAYOUT RENDERER — compone las zonas del layout publicado con coordenadas
 * normalizadas (0..1). El player muestra EXACTAMENTE lo publicado: si una zona
 * falla, las demás siguen renderizando (fallback por zona).
 */
export default function LayoutRenderer({
  bundle,
  settings,
  promotions,
  dishes,
  schedules,
  socials,
  ticker,
  audioConfig,
  serverLive,
  onMetrics,
}: {
  bundle: ScreenBundle
  settings: PublicSettings
  promotions: ScreenBundle["content"]["promotions"]
  dishes: ScreenBundle["content"]["dishes"]
  schedules: ScreenBundle["content"]["schedules"]
  socials: ScreenBundle["content"]["socials"]
  ticker: string[]
  audioConfig: { volume: number; muted: boolean; deviceId: string | null } | null
  serverLive: boolean | null
  onMetrics?: (m: StreamMetrics) => void
}) {
  const layout = bundle.layout
  if (!layout) return null

  const ctx: WidgetContext = {
    settings,
    theme: bundle.theme,
    promotions,
    dishes,
    schedules,
    socials,
    ticker,
    playlist: bundle.playlist,
    bundle,
    audioConfig,
    serverLive,
    onMetrics,
  }

  return (
    <div
      className="relative w-full h-full overflow-hidden"
      style={{
        background: layout.background ?? "var(--tv-bg)",
        aspectRatio: layout.aspectRatio.replace(":", " / "),
        margin: "0 auto",
        maxHeight: "100%",
        maxWidth: "100%",
      }}
    >
      {layout.zones
        .filter((z) => z.visible)
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((z) => (
          <div
            key={z.id}
            className="absolute overflow-hidden"
            style={{
              left: `${z.x * 100}%`,
              top: `${z.y * 100}%`,
              width: `${z.width * 100}%`,
              height: `${z.height * 100}%`,
              zIndex: z.zIndex,
              opacity: z.opacity,
            }}
          >
            <ZoneErrorBoundary name={z.name}>
              <WidgetRenderer zone={z} ctx={ctx} />
            </ZoneErrorBoundary>
          </div>
        ))}
    </div>
  )
}

/** Aísla el fallo de una zona: el resto del layout sigue en pantalla. */
class ZoneErrorBoundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  constructor(props: { name: string; children: ReactNode }) {
    super(props)
    this.state = { failed: false }
  }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed) {
      return (
        <div className="w-full h-full flex items-center justify-center text-white/25" style={{ fontSize: "calc(1.4vh)" }}>
          {this.props.name} no disponible
        </div>
      )
    }
    return this.props.children
  }
}
