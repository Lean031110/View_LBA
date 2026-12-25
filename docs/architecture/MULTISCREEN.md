# Motor de cartelería multipantalla (v3.3)

Este documento describe lo **implementado** (no un plan): modelo de datos,
precedencia de configuración, APIs, publicación por pantalla, player,
streaming independiente, seguridad y limitaciones conocidas.

---

## 1. Arquitectura

```mermaid
flowchart LR
  subgraph Admin["Panel (Next.js)"]
    S["Pantallas"] --- C["Contenido<br/>canales · media · playlists · layouts · programación · streams · emergencia"]
  end

  subgraph Server["Servidor ViewLBA (LXC Debian)"]
    API["API REST<br/>/api/admin/* · /api/screen/config"]
    RT["Realtime (Socket.IO)<br/>salas: screens · admins · pair:NNNNNN"]
    DB[("SQLite<br/>Prisma")]
    MEDIA[("MEDIA_DIR<br/>vídeos/imágenes")]
    THEMES[("THEME_DIR<br/>temas importados")]
    STREAM["stream-service<br/>RTMP :1935 · FLV :8000 · control :8100"]
    API --> DB
    API --> MEDIA
    API --> THEMES
    API --> RT
    API --> STREAM
  end

  subgraph TVs["Pantallas (navegador/kiosco)"]
    TV1["TV-001<br/>token propio"]
    TV2["TV-002<br/>token propio"]
    TV3["TV-003<br/>token propio"]
  end

  TV1 -- "x-screen-token" --> API
  TV2 -- "x-screen-token" --> API
  TV3 -- "x-screen-token" --> API
  RT -. "content:update (solo sus pantallas)" .-> TV1
  RT -. "content:update" .-> TV2
  STREAM -- "HTTP-FLV same-origin (token firmado)" --> TV1
  STREAM -- "HTTP-FLV" --> TV2
```

Separación de responsabilidades:

- **Panel**: administra entidades; nunca decide la precedencia.
- **Servidor**: resuelve la configuración efectiva (`src/lib/signage/resolve.ts`)
  y construye la publicación (`bundle.ts`).
- **Player**: descarga, cachea, valida y renderiza. No reimplementa reglas.
- **stream-service**: ingesta y estado por fuente; no conoce el panel.
- **Adaptadores externos** (Odoo 19): ver `docs/ODOO_19_SIGNAGE_INTEGRATION.md`.

---

## 2. Modelo de datos

```mermaid
erDiagram
  ScreenGroup ||--o{ Screen : agrupa
  Channel ||--o{ Screen : asigna
  Channel ||--o| Playlist : usa
  Channel ||--o| Layout : usa
  Channel ||--o| StreamSource : usa
  Playlist ||--o{ PlaylistItem : contiene
  PlaylistItem }o--o| MediaAsset : referencia
  PlaylistItem }o--o| StreamSource : referencia
  Layout ||--o{ LayoutZone : compone
  ScheduleRule }o--o| Screen : "target screen"
  ScheduleRule }o--o| ScreenGroup : "target group"
  ScheduleRule }o--o| Channel : "target channel"
  ScheduleRule }o--o| Playlist : "sustituye"
  Screen ||--o{ Publication : versiona
  EmergencyMessage }o--o| Screen : "scope"
  EmergencyMessage }o--o| ScreenGroup : "scope"
  MediaAsset ||--o{ EmergencyMessage : "media"
```

Entidades principales (`prisma/schema.prisma`):

| Entidad | Rol |
|---|---|
| `Screen` | Pantalla física; token de pairing, grupo, canal y overrides propios |
| `ScreenGroup` | Agrupación por localización/función |
| `Channel` | Configuración reutilizable (tema, layout, playlist, fuente, volumen) |
| `MediaAsset` | Biblioteca local (checksum, MIME real, dimensiones, thumb) |
| `Playlist` / `PlaylistItem` | Secuencia con duración, transición, ventana de validez |
| `Layout` / `LayoutZone` | Composición declarativa por zonas normalizadas (0..1) |
| `ScheduleRule` | Programación por fecha/día/hora/zona/prioridad |
| `StreamSource` | Fuente de vídeo con **clave propia** (RTMP local, HLS, MP4) |
| `Publication` | Snapshot inmutable del bundle efectivo (historial/rollback) |
| `EmergencyMessage` | Overlay temporal con alcance y expiración |

La migración `20261224013620_multiscreen_engine` es **no destructiva**: crea el
canal `Default`, asigna las pantallas existentes y deja `themeId = NULL` para
que sigan heredando el tema global. No borra pairing, usuarios, contenido ni
historial.

---

## 3. Precedencia de configuración

Implementada **campo a campo** en `resolveEffectiveConfig`:

```
override de pantalla  >  canal asignado  >  configuración predeterminada
```

- `settings` se mezcla **por clave**: un override de `primaryColor` no borra
  el `tickerSpeed` heredado del canal.
- La programación activa sustituye **playlist, layout y tema**, nunca volumen
  ni credenciales.
- `reasons[]` del bundle explica qué fuente ganó cada campo.
- Pruebas: `tests/signage-resolve.test.ts` (18 casos).

---

## 4. Programación determinista

Orden de desempate (`resolveSchedule`):

1. Prioridad (mayor gana).
2. Especificidad: pantalla (4) > grupo (3) > canal (2) > todas (1).
3. Ventana más corta.
4. Hora de inicio más reciente.
5. `id` (estable).

Maneja ventanas nocturnas (`22:00→02:00`): la madrugada pertenece al día
anterior para el filtro de día de la semana. Todo se evalúa en la zona de la
regla (`America/Havana` por defecto).

Si no hay regla activa → `schedule.active = null`; el player mantiene la
configuración base (filler) y no se queda en blanco.

---

## 5. Publicación por pantalla

`GET /api/screen/config` (autenticado por `x-screen-token` + `x-screen-code`):

- Deriva la identidad del **token**, nunca de un `screenId` libre.
- Devuelve: pantalla, canal, configuración efectiva, tema resuelto, layout,
  playlist, fuente de vídeo, programación activa, emergencia, contenido global,
  settings públicos, assets a precargar y `reasons`.
- **Nunca** incluye `streamKey`, `tokenHash` ni datos administrativos.
- `ETag: "s-<hash>"` estable; `If-None-Match` → `304`.
- `POST /api/screen/config` reporta resolución, versión del player y orientación.
- Admin autenticado puede previsualizar otra pantalla con `?screenId=` (incluye
  borradores de layout).

`Publication` permite publicar (POST `/api/admin/publications`) y volver a una
versión anterior (`/api/admin/publications/[id]/rollback`), auditado.

---

## 6. Player y funcionamiento sin LAN

- `TvDisplay` intenta `/api/screen/config`; si no hay token o es inválido cae al
  bundle global histórico (`/api/content`) para no dejar la TV en negro.
- Cachea el último bundle y contenido válidos en `localStorage` (24 h) y sigue
  reproduciendo sin red, mostrando el aviso «Sin conexión».
- Al volver la red, reconcilia por ETag/version sin reiniciar el reproductor.
- Si hay layout publicado, renderiza **exactamente** sus zonas
  (`LayoutRenderer`), con `ZoneErrorBoundary` por zona: una zona rota no tumba
  el resto.
- Playlist: rota por duración, salta elementos inválidos y registra el fallo.
- Stream: mpegts.js con reconexión, watchdog y fallback.

---

## 7. Streaming independiente por pantalla

- Cada `StreamSource` RTMP tiene `app` + `streamKey` **propios**.
- `stream-service` relee las fuentes activas de SQLite cada 2 s y valida la
  publicación contra **cualquiera** de ellas (o la clave global histórica).
- Estado por fuente: `live`, `since`, `viewers`, `publisherIp`, `bitrateKbps`,
  `resolution`, `uptimeSec`, `lastPacketAt` — expuesto en `/status` y
  `/api/admin/stream-sources/[id]/status`.
- La reproducción usa `/api/stream/source/<id>/live.flv?t=<token>`: el token
  HMAC ata fuente + pantalla + expiración; la clave nunca llega al navegador.
- Rotar la clave de A no afecta a B; revocar A solo cae en las pantallas que la
  usan.
- Pruebas: `tests/stream-pipeline.test.ts` (pipeline real con ffmpeg) y
  `tests/signage-token.test.ts` (aislamiento del token).

---

## 8. Seguridad

- Token de pairing: 24 bytes aleatorios, en DB solo `sha256`; comparación en
  tiempo constante.
- Overrides de pantalla/canal: **lista blanca** de claves; rechazo de
  `javascript:`, `data:` y de cualquier clave interna (`streamKey`, `tokenHash`).
- Widgets/layouts declarativos: no se acepta HTML/JS; solo tipos permitidos.
- Layout en borrador **no** llega a las TVs.
- Borrado de medios bloqueado si están referenciados (409 con la lista).
- Eventos realtime dirigidos solo a las pantallas afectadas.
- Backups: DB verificada + medios + temas; los secretos (`/etc/viewlba.env`)
  quedan fuera del archivo y se respaldan aparte.

---

## 9. Compatibilidad de navegadores y medios

| Navegador / dispositivo | Panel | Player | FLV (mpegts.js) | HLS (hls.js) | Notas |
|---|---|---|---|---|---|
| Chrome/Edge 110+ (PC) | ✅ | ✅ | ✅ (MSE) | ✅ | Referencia |
| Chrome Android TV / TV boxes | ✅ | ✅ | ✅ | ✅ | Sin worker (config del player) |
| Firefox 115+ | ✅ | ✅ | ✅ (MSE) | ✅ | |
| Safari 16+ (macOS) | ✅ | ✅ | ⚠️ MSE limitado | ✅ (nativo) | Preferir HLS |
| Safari iPadOS | ⚠️ | ✅ | ⚠️ | ✅ | Kiosco guiado |
| WebView antiguos (Android 7) | ⚠️ | ✅ | ⚠️ | ⚠️ | Probar en el dispositivo real |

| Formato | Soportado | Detección |
|---|---|---|
| Imagen PNG/JPEG/WebP/GIF | ✅ | magic bytes + dimensiones (sharp) |
| Vídeo MP4 (H.264/AAC) | ✅ | MIME real + reproducción directa |
| Vídeo HEVC/AV1 | ⚠️ según dispositivo | puede fallar → fallback |
| HLS (`.m3u8`) | ✅ | hls.js o nativo |
| RTMP ingest (OBS) | ✅ | servidor Node-Media-Server |
| FLV playback | ✅ | mpegts.js vía proxy same-origin |
| Audio MP3/AAC | ✅ | navegador |

No se transcodifica por defecto: se recomienda H.264/AAC para minimizar CPU.

---

## 10. Limitaciones conocidas (honestas)

- **QR**: el widget muestra un patrón decorativo + la URL; no es un QR
  escaneable (no se añadió dependencia de generación).
- **Captura remota de pantalla** del player: no implementada.
- **Editor visual drag-and-drop**: el panel crea layouts por presets y edita
  zonas vía API; el editor libre con snapping queda pendiente.
- **Rollback de publicación**: restaura la configuración efectiva de la
  pantalla (tema/layout/playlist/fuente/volumen), no el contenido histórico
  completo de la DB.
- **Validación en Proxmox real**: pendiente (sin host PVE). Ver
  `docs/deploy/PROXMOX_CHECKLIST.md`.
- **Carga medida**: no se han documentado límites de N pantallas con hardware
  real; el diseño evita transcodificación y limita concurrencia de miniaturas.
