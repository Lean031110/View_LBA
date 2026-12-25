# Checklist de aceptación en Proxmox VE

Registra el resultado real (PASS / FAIL / BLOCKED) con versión, comandos y
logs. No marques PASS sin evidencia.

## Entorno

- Fecha:
- Versión Proxmox (`pveversion`):
- Plantilla Debian (`pveam list local`):
- CTID / hostname / recursos:
- Almacenamiento:
- Red (bridge, IP, gateway):

## Instalación

| # | Comprobación | Comando | Resultado | Evidencia |
|---|---|---|---|---|
| 1 | CT creado no privilegiado | `pct config <CTID> \| grep unprivileged` | | |
| 2 | Autostart activo | `pct config <CTID> \| grep onboot` | | |
| 3 | Instalador completó | `bash deploy/proxmox/create-ct.sh …` | | |
| 4 | Servicios activos | `systemctl status viewlba-app viewlba-realtime viewlba-stream` | | |
| 5 | Health app | `curl -fsS http://127.0.0.1:3000/api/health` | | |
| 6 | Health realtime | `curl -fsS http://127.0.0.1:3004/health` | | |
| 7 | Health stream | `curl -fsS http://127.0.0.1:8100/health` | | |
| 8 | Permisos datos | `stat -c '%U:%G %a' /var/lib/viewlba` | | |
| 9 | Secretos 600 root | `stat -c '%U:%G %a' /etc/viewlba.env` | | |

## Acceso LAN y pairing

| # | Comprobación | Resultado |
|---|---|---|
| 10 | Panel abre desde otro equipo (`http://IP:3000/admin`) | |
| 11 | Primer admin creado (`init-production.ts`) | |
| 12 | TV abre `/?view=tv` y muestra código de 6 dígitos | |
| 13 | Pairing desde el panel entrega token | |
| 14 | Dos pantallas muestran contenido distinto | |
| 15 | Cada pantalla con su tema/layout/playlist | |
| 16 | Dos fuentes RTMP simultáneas (OBS A y B) | |
| 17 | Cambiar/rotar clave de A no interrumpe B | |
| 18 | Emergencia solo en el alcance seleccionado | |

## Persistencia y recuperación

| # | Comprobación | Resultado |
|---|---|---|
| 19 | Backup manual (`systemctl start viewlba-backup`) | |
| 20 | Backup diario programado (`systemctl list-timers`) | |
| 21 | Restore verificado en un CT limpio | |
| 22 | `pct reboot` → health OK y datos intactos | |
| 23 | Reinicio del host PVE → CT arranca solo y health OK | |
| 24 | Actualización con `--upgrade` conserva datos | |
| 25 | Rollback tras actualización fallida | |

## Limitaciones conocidas

- El QR de los widgets es decorativo (no escaneable todavía).
- La captura remota de pantalla del player no está implementada.
- Sin host PVE en el entorno de desarrollo: pasos 1–9 validados en Debian
  local; 10–25 pendientes de ejecución real.
