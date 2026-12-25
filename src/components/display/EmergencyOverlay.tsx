"use client"

import { AlertTriangle } from "lucide-react"
import type { EmergencyDTO } from "@/lib/signage/types"

/**
 * OVERLAY DE EMERGENCIA — solo se renderiza en las pantallas del alcance
 * seleccionado (el servidor decide) y desaparece al expirar o retirarse.
 */
export default function EmergencyOverlay({ emergency }: { emergency: EmergencyDTO | null }) {
  if (!emergency) return null
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-[2vh] bg-black/92 text-center px-[6vw]"
      role="alert"
    >
      <AlertTriangle size="6vh" className="text-amber-400" />
      <div
        className="tv-font-display uppercase tracking-wide"
        style={{ fontSize: "calc(6vh * var(--fscale,1))", lineHeight: 1.05 }}
      >
        {emergency.message}
      </div>
      {emergency.mediaUrl && (
        <img src={emergency.mediaUrl} alt="" className="max-h-[45vh] max-w-[80vw] object-contain rounded-xl" />
      )}
    </div>
  )
}
