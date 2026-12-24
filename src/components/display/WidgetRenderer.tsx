"use client"

import { useEffect, useState } from "react"
import type { PublicSettings } from "@/lib/types"
import type { LayoutZoneDTO, PlaylistDTO, PlaylistItemDTO, ScreenBundle } from "@/lib/signage/types"
import Clock from "./Clock"
import NewsTicker from "./NewsTicker"
import PromotionsCarousel from "./PromotionsCarousel"
import DishOfTheDay from "./DishOfTheDay"
import SocialLinks from "./SocialLinks"
import RestaurantLogo from "./RestaurantLogo"
import StreamPlayer, { type StreamMetrics } from "./StreamPlayer"

/**
 * RENDERER DECLARATIVO DE WIDGETS — el player interpreta SOLO tipos
 * permitidos y configuración validada en servidor. Nunca ejecuta HTML/JS
 * aportado por un layout.
 */
export interface WidgetContext {
  settings: PublicSettings
  theme: ScreenBundle["theme"]
  promotions: ScreenBundle["content"]["promotions"]
  dishes: ScreenBundle["content"]["dishes"]
  schedules: ScreenBundle["content"]["schedules"]
  socials: ScreenBundle["content"]["socials"]
  ticker: string[]
  playlist: PlaylistDTO | null
  bundle: ScreenBundle
  audioConfig: { volume: number; muted: boolean; deviceId: string | null } | null
  serverLive: boolean | null
  onMetrics?: (m: StreamMetrics) => void
}

const text = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback)
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback)
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback)

export default function WidgetRenderer({ zone, ctx }: { zone: LayoutZoneDTO; ctx: WidgetContext }) {
  const cfg = zone.config ?? {}
  const { settings } = ctx

  switch (zone.widgetType) {
    case "clock":
      return (
        <Clock
          clockFormat={text(cfg.clockFormat, settings.clockFormat)}
          showDate={bool(cfg.showDate, settings.showDate)}
          showSeconds={bool(cfg.showSeconds, settings.showSeconds)}
          showDay={settings.showDay}
          timezone={settings.timezone}
          language={settings.language}
          themeStyle={ctx.theme?.spec.clock.style ?? "classic"}
        />
      )
    case "logo":
      return <RestaurantLogo logoUrl={text(cfg.imageUrl, settings.logoUrl ?? "") || null} restaurantName={settings.restaurantName} size={settings.logoSize} />
    case "ticker":
      return (
        <NewsTicker
          messages={ctx.ticker}
          speed={num(cfg.speed, settings.tickerSpeed)}
          paused={settings.tickerPaused}
          restaurantName={settings.restaurantName}
          themeStyle={ctx.theme?.spec.ticker.style ?? "classic"}
        />
      )
    case "promotions":
      return (
        <PromotionsCarousel
          promotions={ctx.promotions as never}
          animationsEnabled={settings.animationsEnabled}
          animationSpeed={settings.animationSpeed}
          themeTransition={ctx.theme?.spec.carousel.transition ?? "slide"}
        />
      )
    case "dish":
      return <DishOfTheDay dishes={ctx.dishes as never} animationsEnabled={settings.animationsEnabled} animationSpeed={settings.animationSpeed} />
    case "menu":
      return <MenuZone items={ctx.dishes as { name: string; price: string | null; description: string | null }[]} accent={settings.accentColor} />
    case "socials":
      return <SocialLinks socials={ctx.socials as never} animationsEnabled={settings.animationsEnabled} />
    case "image":
      return <MediaZone url={text(cfg.imageUrl)} fit={zone.fit} alt={text(cfg.title, zone.name)} />
    case "video":
      return <VideoZone url={text(cfg.videoUrl)} fit={zone.fit} />
    case "live-stream":
      return (
        <StreamPlayer
          settings={settings}
          audioConfig={ctx.audioConfig}
          onMetrics={ctx.onMetrics}
          serverLive={ctx.serverLive}
          initialSinkId={null}
          localFlvUrl={ctx.bundle.stream?.playbackUrl ?? null}
        />
      )
    case "playlist":
      return <PlaylistZone playlist={ctx.playlist} ctx={ctx} />
    case "text":
      return <TextZone title={text(cfg.title)} body={text(cfg.text)} accent={settings.accentColor} />
    case "qr":
      return <QrZone url={text(cfg.url)} label={text(cfg.label, "Escanea para ver más")} accent={settings.primaryColor} />
    case "schedule":
      return <ScheduleZone schedules={ctx.schedules as never} timezone={settings.timezone} />
    default:
      return <TextZone title={zone.name} body="Widget no soportado (actualiza el player)" accent="#888" />
  }
}

function MediaZone({ url, fit, alt }: { url: string; fit: string; alt: string }) {
  if (!url) return <Placeholder label={alt} />
  return <img src={url} alt={alt} className="w-full h-full" style={{ objectFit: fit === "contain" ? "contain" : "cover" }} />
}

function VideoZone({ url, fit }: { url: string; fit: string }) {
  if (!url) return <Placeholder label="Vídeo no configurado" />
  return (
    <video
      src={url}
      className="w-full h-full"
      style={{ objectFit: fit === "contain" ? "contain" : "cover" }}
      autoPlay
      muted
      loop
      playsInline
    />
  )
}

function TextZone({ title, body, accent }: { title: string; body: string; accent: string }) {
  return (
    <div
      className="w-full h-full flex flex-col justify-center gap-[1vh] px-[1vw]"
      style={{ background: "color-mix(in srgb, var(--tv-surface) 70%, transparent)" }}
    >
      {title && (
        <div className="tv-font-display uppercase" style={{ fontSize: "calc(3.2vh * var(--fscale,1))", color: accent }}>
          {title}
        </div>
      )}
      {body && (
        <div className="whitespace-pre-wrap" style={{ fontSize: "calc(2.1vh * var(--fscale,1))", lineHeight: 1.35 }}>
          {body}
        </div>
      )}
    </div>
  )
}

function QrZone({ url, label, accent }: { url: string; label: string; accent: string }) {
  // Limitación conocida: se muestra un patrón decorativo + la URL (no es un QR
  // escaneable). Documentado en docs/architecture/MULTISCREEN.md.
  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-[1vh] text-center p-[1vw]">
      <div className="grid grid-cols-7 gap-[2px] p-[0.6vh]" style={{ background: "#fff" }}>
        {Array.from({ length: 49 }, (_, i) => (
          <span
            key={i}
            style={{ width: "calc(1.6vh)", height: "calc(1.6vh)", background: (i * 7 + (i % 3)) % 5 === 0 ? "#000" : "#fff" }}
          />
        ))}
      </div>
      <div style={{ color: accent, fontSize: "calc(1.6vh * var(--fscale,1))" }}>{label}</div>
      {url && (
        <div className="break-all text-white/60" style={{ fontSize: "calc(1.2vh)" }}>
          {url}
        </div>
      )}
    </div>
  )
}

function ScheduleZone({
  schedules,
  timezone,
}: {
  schedules: { name: string; startTime: string; endTime: string }[]
  timezone: string
}) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(now)
  return (
    <div className="w-full h-full flex items-center justify-center">
      <div className="flex gap-[1.5vw] flex-wrap justify-center">
        {schedules.map((s) => (
          <div
            key={s.name}
            className={`px-[1vw] py-[0.6vh] rounded-lg ${time >= s.startTime && time < s.endTime ? "bg-white/15" : "bg-white/5"}`}
          >
            <div className="tv-font-display" style={{ fontSize: "calc(2vh * var(--fscale,1))" }}>
              {s.name}
            </div>
            <div className="text-white/60" style={{ fontSize: "calc(1.4vh * var(--fscale,1))" }}>
              {s.startTime}–{s.endTime}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Placeholder({ label }: { label: string }) {
  return (
    <div className="w-full h-full flex items-center justify-center text-white/30" style={{ fontSize: "calc(1.6vh)" }}>
      {label}
    </div>
  )
}

function MenuZone({
  items,
  accent,
}: {
  items: { name: string; price: string | null; description: string | null }[]
  accent: string
}) {
  return (
    <div className="w-full h-full overflow-hidden px-[1vw] py-[0.6vh] flex flex-col gap-[0.6vh]">
      {items.slice(0, 8).map((d, i) => (
        <div key={`${d.name}-${i}`} className="flex items-baseline justify-between gap-[1vw] border-b border-white/10 pb-[0.4vh]">
          <div className="min-w-0">
            <div className="truncate" style={{ fontSize: "calc(2vh * var(--fscale,1))" }}>
              {d.name}
            </div>
            {d.description && (
              <div className="truncate text-white/50" style={{ fontSize: "calc(1.3vh)" }}>
                {d.description}
              </div>
            )}
          </div>
          {d.price && (
            <div style={{ color: accent, fontSize: "calc(2vh * var(--fscale,1))" }}>{d.price}</div>
          )}
        </div>
      ))}
      {items.length === 0 && <Placeholder label="Menú vacío" />}
    </div>
  )
}

/** Playlist: rota items con su duración; salta inválidos sin bloquear el resto. */
function PlaylistZone({ playlist, ctx }: { playlist: PlaylistDTO | null; ctx: WidgetContext }) {
  const items = (playlist?.items ?? []).filter((i) => i.enabled)
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (items.length === 0) return
    const current = items[index % items.length]
    const ms = Math.max(1000, current.durationMs || 10_000)
    const t = setTimeout(() => setIndex((i) => (i + 1) % items.length), ms)
    return () => clearTimeout(t)
  }, [index, items])

  if (items.length === 0) return <Placeholder label="Playlist vacía" />
  const item = items[index % items.length]
  if (failed.has(item.id)) {
    return <Placeholder label="Saltando contenido no disponible" />
  }
  return (
    <div className="w-full h-full">
      <PlaylistItemView item={item} ctx={ctx} onError={() => setFailed((f) => new Set(f).add(item.id))} />
    </div>
  )
}

function PlaylistItemView({ item, ctx, onError }: { item: PlaylistItemDTO; ctx: WidgetContext; onError: () => void }) {
  if (item.kind === "media" && item.mediaUrl) {
    if (item.mimeType?.startsWith("video/")) {
      return (
        <video
          key={item.id}
          src={item.mediaUrl}
          className="w-full h-full"
          style={{ objectFit: item.fit === "contain" ? "contain" : "cover" }}
          autoPlay
          muted
          playsInline
          onError={onError}
        />
      )
    }
      return (
      <img
        key={item.id}
        src={item.mediaUrl}
        alt=""
        className="w-full h-full"
        style={{ objectFit: item.fit === "contain" ? "contain" : "cover" }}
        onError={onError}
      />
    )
  }
  if (item.kind === "stream") {
    return (
      <StreamPlayer
        settings={ctx.settings}
        audioConfig={ctx.audioConfig}
        onMetrics={ctx.onMetrics}
        serverLive={ctx.serverLive}
        localFlvUrl={ctx.bundle.stream?.playbackUrl ?? null}
      />
    )
  }
  if (item.kind === "message") {
    return <TextZone title="" body={text(item.config.text)} accent={ctx.settings.accentColor} />
  }
  if (item.kind === "widget" && item.widgetType) {
    return (
      <WidgetRenderer
        zone={{
          id: item.id,
          name: item.widgetType,
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          zIndex: 0,
          widgetType: item.widgetType,
          config: item.config,
          fit: item.fit,
          opacity: 1,
          visible: true,
        }}
        ctx={ctx}
      />
    )
  }
  return <Placeholder label="Contenido no disponible" />
}
