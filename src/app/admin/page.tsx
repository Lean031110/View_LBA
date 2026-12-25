import { redirect } from "next/navigation"

/** Alias estable del panel: /admin → /?view=admin (documentación y accesos directos). */
export default function AdminAlias() {
  redirect("/?view=admin")
}
