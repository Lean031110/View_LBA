# ViewLBA en Proxmox VE (Debian LXC)

Guía real de instalación, operación, actualización y recuperación de ViewLBA
dentro de un contenedor **Debian 12/13 LXC no privilegiado** en Proxmox VE.
El servidor **nunca** se instala sobre el host Proxmox.

> Estado de validación: los scripts están escritos y validados con `bash -n`,
> y el flujo equivalente (build + migraciones + servicios + health checks +
> backup/restore) se probó en Debian local. **La ejecución final sobre un host
> Proxmox VE real está pendiente** (ver §10).

---

## 1. Requisitos

| Recurso | Mínimo | Recomendado |
|---|---|---|
| vCPU | 2 | 2–4 |
| RAM | 1 GB | 2 GB (4 GB con muchas TVs) |
| Disco | 4 GB | 8–16 GB + almacenamiento para vídeos |
| Red | 1 interfaz LAN | IP fija o DHCP reservado |
| Proxmox | 8.x | 8.x actualizado |

Puertos usados por ViewLBA (todos **LAN**):

| Puerto | Servicio | Exposición |
|---|---|---|
| 3000/tcp | Panel + API + player (Next.js) | LAN (nunca Internet) |
| 3003/tcp | Realtime Socket.IO (navegadores/TVs) | **LAN** — las TVs se conectan aquí |
| 1935/tcp | Ingesta RTMP (OBS/ffmpeg) | LAN (o solo las IPs de los PCs que emiten) |
| 8000/tcp | HTTP-FLV (proxy de vídeo) | **interno** (loopback) |
| 3004/tcp | API interna del realtime | **interno** (loopback) |
| 8100/tcp | Control del stream-service | **interno** (loopback) |
| 22/tcp | SSH del CT | solo administración |

La lista real la determina `/etc/viewlba.env` (`APP_PORT`, `REALTIME_PORT`,
`RTMP_PORT`, `HTTP_FLV_PORT`, `REALTIME_INTERNAL_PORT`, `STREAM_CONTROL_PORT`).
Los valores por defecto son los de la tabla y el instalador los escribe si
faltan; nunca los inventes: consulta el `.env` del servidor.

No publiques 8000/8100 ni 3004 fuera del CT: el proxy de la app los consume por
`127.0.0.1`. El puerto **3003 sí debe ser alcanzable desde la LAN**, porque el
navegador de cada TV abre el WebSocket ahí; si lo bloqueas, el panel funciona
pero las TVs dejan de recibir cambios en tiempo real (siguen refrescando por
polling cada 10 s).

---

## 2. Instalación automática (host Proxmox)

```bash
# En el HOST, como root, desde un checkout del repo:
bash deploy/proxmox/create-ct.sh \
  --ctid 120 \
  --hostname viewlba \
  --cores 2 --ram 2048 --disk 8 \
  --bridge vmbr0 --ip 192.168.1.50/24 --gw 192.168.1.1 \
  --storage local-lvm \
  --yes
```

El script:

1. Verifica que es Proxmox VE (`pveversion`, `pct`, `pvesm`).
2. Muestra un resumen y pide confirmación (salvo `--yes`).
3. Crea un CT Debian **no privilegiado** con `keyctl=1` (necesario para
   navegadores/Node en algunos kernels) y **sin** `nesting` ni capabilities
   extra.
4. Activa autostart (`--onboot 1`) y arranca el CT.
5. Copia el checkout y ejecuta `install-in-ct.sh` dentro del CT.
6. Si algo falla, deja el CT para depurar y muestra logs.

No modifica firewall, repositorios ni storage del host.

### Plantilla Debian

Si no hay plantilla:

```bash
pveam update
pveam available | grep debian-12
pveam download local debian-12-standard_12.7-1_amd64.tar.zst
```

---

## 3. Instalación manual (CT ya creado)

```bash
pct enter 120
apt-get update && apt-get install -y curl ca-certificates
# Copia el repo (o un artefacto) al CT:
#   pct push 120 viewlba-3.2.3.tar.gz /root/viewlba-3.2.3.tar.gz
bash /root/install-in-ct.sh --from-checkout /root/viewlba
```

`install-in-ct.sh`:

- Exige Debian 12/13, systemd PID 1, arquitectura x86_64/aarch64.
- Comprueba RAM (≥1 GB) y disco libre (≥4 GB).
- Instala dependencias (`ffmpeg`, `sqlite3`, `rsync`, `openssl`, …).
- Instala **bun fijado** (`BUN_VERSION`, por defecto 1.4.2) verificando el
  `SHASUMS256.txt` oficial del release.
- Crea el usuario de sistema `viewlba` (sin login, sin root).
- Genera secretos aleatorios **solo la primera vez** y los conserva.
- Mantiene los datos en `/var/lib/viewlba` (fuera del código reemplazable):
  - `db/custom.db` — base SQLite
  - `media/` — biblioteca multimedia
  - `themes/` — temas importados
  - `backups/` — backups verificados
- Instala y arranca `viewlba-app`, `viewlba-realtime`, `viewlba-stream`.
- Espera `/api/health` real (90 s) y muestra URL/IP/estado.
- Es **idempotente**: repetirlo no duplica usuarios ni rota claves.

### Rutas persistentes y arranque (`scripts/start.ts`)

El servidor de producción se lanza con `bun scripts/start.ts`, que antes de
arrancar `.next/standalone/server.js` fija:

- `HOSTNAME=0.0.0.0` (salvo `VIEWLBA_HOST`) para que las TVs de la LAN
  alcancen el panel; sin esto Next escucha solo en el hostname del contenedor.
- Rutas **absolutas** por defecto si el entorno no las define:
  `DATABASE_URL=file:<APP_DIR>/db/dev.db`, `MEDIA_DIR=<APP_DIR>/upload`,
  `BACKUP_DIR=<APP_DIR>/backups`, `LOG_DIR=<APP_DIR>/logs`. En el LXC
  `/etc/viewlba.env` sobrescribe con `/var/lib/viewlba/...`.

El artefacto (`bun run build`) ya **no** incluye `db/`, `upload/`, `backups/`,
`logs/`, `tmp/`, `.git` ni `.env`: los datos viven siempre fuera de la carpeta
reemplazable, así que actualizar el código no borra contenido.

### Artefacto con checksum (recomendado para producción)

```bash
bash install-in-ct.sh \
  --artifact https://mi-servidor/viewlba-3.2.3.tar.gz \
  --sha256 0123456789abcdef... \
  --version 3.2.3
```

Sin `--sha256` el instalador rechaza artefactos remotos: nunca se instala
"latest" sin integridad.

---

## 4. Primer arranque

```bash
pct exec 120 -- runuser -u viewlba -- bash -lc \
  'cd /opt/viewlba && bun scripts/init-production.ts'
```

Abre `http://192.168.1.50:3000/admin` desde cualquier equipo de la LAN.

Para las TVs: `http://192.168.1.50:3000/?view=tv` (kiosco/pantalla completa).
El emparejamiento por código de 6 dígitos está en **Pantallas → Nueva pantalla**
o **Vincular**.

### 4.1 Poner 4 TVs con contenido distinto (receta verificada)

1. **Crear una pantalla por TV**: *Pantallas → Nueva pantalla* (código
   `TV-001`…`TV-004`, grupo «Salón» / «Entrada» / «Cocina» / «Terraza»).
2. **Emparejar** cada TV: en el navegador de la TV abre
   `http://IP:3000/?view=tv`, anota el código de 6 dígitos que muestra y
   vincúlalo desde el panel. El token de esa pantalla queda en su navegador;
   no se comparte con las demás.
3. **Canales** (opcional pero recomendado): crea un canal «Menú Sala» y otro
   «Promos Barra» en *Canales*. Asigna cada pantalla a un canal.
4. **Contenido por pantalla**: en *Pantallas → (pantalla) → Configuración*
   elige tema, layout, playlist y volumen. Ahí mismo puedes asignar una
   **fuente de vídeo** distinta por pantalla (o dejar que herede la del canal).
   La precedencia es siempre: **override de pantalla > canal > configuración
   global**.
5. **Streaming independiente**: *Streaming → Nueva fuente* crea una fuente RTMP
   por TV; copia su clave al OBS de esa TV
   (`rtmp://IP:1935/live/<clave>`, ver `docs/OBS_SETUP.md`). Revocar o rotar la
   clave de la fuente A no toca la fuente B.
6. **Comprobación rápida**: `GET /api/admin/screens` devuelve `channelId`,
   `themeId` y `streamSourceId` distintos por pantalla; en las TVs cada una
   debe mostrar el tema/vídeo que le asignaste.

---

## 5. Operación diaria

```bash
# Estado
pct exec 120 -- systemctl status viewlba-app viewlba-realtime viewlba-stream
pct exec 120 -- systemctl list-timers 'viewlba-*'

# Logs
pct exec 120 -- journalctl -u viewlba-app -f
pct exec 120 -- journalctl -u viewlba-stream -n 100

# Reinicio controlado
pct exec 120 -- systemctl restart viewlba-app viewlba-realtime viewlba-stream

# Backup manual (DB + medios + temas + manifiesto)
pct exec 120 -- systemctl start viewlba-backup.service
pct exec 120 -- ls -lh /var/lib/viewlba/backups
```

El backup diario (03:30) y el mantenimiento semanal (domingo 04:30) se
activan con los timers. `site-backup.ts` deja un `.tar.gz` + `.sha256` con
la DB verificada (`PRAGMA integrity_check`), medios, temas y un manifiesto.

### Restaurar

```bash
pct exec 120 -- systemctl stop viewlba-app viewlba-realtime viewlba-stream
pct exec 120 -- runuser -u viewlba -- bash -lc \
  'cd /opt/viewlba && bun scripts/site-restore.ts \
     --file /var/lib/viewlba/backups/viewlba-site-XXXX.tar.gz --confirm'
pct exec 120 -- systemctl start viewlba-app viewlba-realtime viewlba-stream
```

La restauración verifica SHA-256 del archivo, el manifiesto y la integridad
de la DB; guarda una copia pre-restore.

---

## 6. Actualizar y hacer rollback

```bash
# Copia el nuevo checkout al CT y actualiza:
pct push 120 viewlba /root/viewlba --recursive
pct exec 120 -- bash /root/viewlba/deploy/proxmox/install-in-ct.sh \
  --upgrade --from-checkout /root/viewlba --version 3.3.0
```

El instalador:

1. Ejecuta un **backup completo verificado** (aborta si falla).
2. Compila la nueva versión en `/opt/viewlba.new`.
3. Detiene servicios, mueve la actual a `/opt/viewlba.prev`, despliega.
4. Aplica migraciones; si fallan, restaura el código anterior.
5. Arranca y espera health; si no responde, **rollback automático**.

Rollback manual:

```bash
pct exec 120 -- systemctl stop viewlba-app viewlba-realtime viewlba-stream
pct exec 120 -- bash -c 'rm -rf /opt/viewlba && mv /opt/viewlba.prev /opt/viewlba'
pct exec 120 -- systemctl start viewlba-app viewlba-realtime viewlba-stream
# Si la migración cambió el esquema, restaura también la DB del backup.
```

---

## 7. Almacenamiento de vídeos grandes (opcional)

Los vídeos viven en `MEDIA_DIR` (`/var/lib/viewlba/media`). Si necesitas más
espacio:

```bash
# En el HOST: bind mount de un dataset dedicado (requiere reinicio del CT)
pct set 120 -mp0 /ruta/en/host/viewlba-media,mp=/var/lib/viewlba/media
pct reboot 120
```

Ajusta permisos para que `viewlba` pueda escribir (`chown -R 100000:100000` si
el CT es no privilegiado y el mount es un directorio del host, o usa un
volumen LXC gestionado por Proxmox).

---

## 8. Firewall recomendado

- **Host**: no publiques 3000/1935 a Internet. Si el host tiene firewall,
  permite esos puertos solo desde la subred LAN.
- **CT**: `ufw` opcional, permitiendo `3000/tcp` y `1935/tcp` desde la LAN y
  denegando el resto entrante.
- 3004, 8000 y 8100 quedan en loopback (no los abras).

---

## 9. Recuperación tras corte eléctrico

- El CT tiene `onboot=1`; los servicios tienen `Restart=always`.
- SQLite se recupera con journal; el player mantiene el último bundle en
  `localStorage` y sigue reproduciendo sin red.
- Tras el arranque: `curl http://IP:3000/api/health` debe devolver `ok`.
- Si el stream-service arranca antes que la red, se recupera solo; el estado
  de las fuentes se relee de la DB cada 2 s.

---

## 10. Pruebas realizadas y pendientes

| Prueba | Estado |
|---|---|
| `bash -n` de ambos scripts | PASS |
| Build standalone + migraciones en Debian local | PASS |
| Servicios systemd (app/realtime/stream) + health | PASS (Debian local, no LXC) |
| Backup/restore completo (DB+medios+temas) | PASS |
| Instalación real en host Proxmox VE | **PENDIENTE** (sin host PVE) |
| Reinicio del CT y del host PVE | **PENDIENTE** (requiere PVE) |
| `systemd-analyze verify` de las 7 unidades (renderizadas) | PASS (`deploy/proxmox/verify-units.sh`) |
| `shellcheck -S warning` de `create-ct.sh`, `install-in-ct.sh`, `verify-units.sh` | PASS |
| Integración HTTP real: 2 pantallas → fuentes de vídeo distintas, token renovable y revocación 403 | PASS (`tests/integration/signage-api.test.ts`) |
| E2E Playwright (52 escenarios, incluye publisher RTMP real y 304 por ETag) | PASS |
| Suite unitaria completa (`bun test`) | PASS (996 pass, 32 skip de integración sin servidor) |

Cuando haya un host PVE, ejecuta el checklist de
`docs/deploy/PROXMOX_CHECKLIST.md` y registra versión de PVE/Debian, recursos,
logs, estado de servicios, health, acceso LAN, pairing, reinicio y recuperación.

---

## 11. Desinstalación segura

```bash
# Dentro del CT
systemctl disable --now viewlba-app viewlba-realtime viewlba-stream \
  viewlba-backup.timer viewlba-maintenance.timer
rm -f /etc/systemd/system/viewlba-*.service /etc/systemd/system/viewlba-*.timer
systemctl daemon-reload

# Conserva backups y datos si quieres poder volver:
tar -czf /root/viewlba-data-$(date +%F).tar.gz /var/lib/viewlba /etc/viewlba.env

# Borrado definitivo (¡irreversible!)
# rm -rf /opt/viewlba /var/lib/viewlba /var/log/viewlba /etc/viewlba.env
# userdel viewlba

# En el host: destruir el CT
# pct stop 120 && pct destroy 120
```
