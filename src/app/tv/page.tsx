import { redirect } from "next/navigation"

/** Alias estable del player: /tv → /?view=tv (kiosco y documentación). */
export default function TvAlias() {
  redirect("/?view=tv")
}
