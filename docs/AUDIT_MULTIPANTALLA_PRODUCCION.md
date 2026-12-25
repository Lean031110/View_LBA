# Auditoría de producción multipantalla — 2026-12-24

Alcance: dejar ViewLBA funcionando como cartelería digital local multipantalla
(varias TVs, cada una con su tema, layout, playlist, programación y fuente de
vídeo) con instalación real en un contenedor Debian LXC de Proxmox VE.

| Dato | Valor |
|---|---|
| Rama de trabajo | `audit/multipantalla-produccion` |
| Base | `fd68e88` (`consolidate/production-v1` = contenido de `main`) |
| Entorno probado | Debian 13 (contenedor), bun 1.4.2, Next 16.4.6, Prisma 6.19.3 |
| Host Proxmox VE | **no disponible en este entorno** (bloqueo declarado) |

## 1. Baseline y causa raíz de los fallos encontrados

| # | Hallazgo | Causa raíz | Estado |
|---|---|---|---|
| 1 | `bun run build` fallaba con `TypeError: Cannot read properties of null (reading 'useContext')` al prerenderizar `/` y `/_global-error` | El entorno exportaba `NODE_ENV=development`; Next 16 compila en modo dev y el prerender revienta. Reproducido también sobre el árbol del commit base → **no era una regresión de la rama**, era un bloqueo de instalación dependiente del entorno | **Corregido**: `scripts/build.ts` fuerza `NODE_ENV=production` |
| 2 | El ETag/`version` del bundle podía oscilar entre dos peticiones idénticas | El hash incluía el token de reproducción firmado (que cambia en cada emisión) | **Corregido**: `streamForHash()` excluye el token; test de integración con diagnóstico de campo |
| 3 | Una TV podía pedir el FLV de una fuente que ya no tenía asignada mientras su token siguiera vigente | El token probaba *quién* pedía, pero no se revalidaba el *derecho* | **Corregido**: `isScreenAuthorizedForSource()` en cada petición (403 inmediato) |
| 4 | Borrado de medios/temas aceptaba rutas manipuladas (`..`) | Concatenación de rutas sin `realpath` | **Corregido**: `src/lib/safe-path.ts` aplicado a medios, `files/[...path]`, upload, health y temas |
| 5 | Migración del canal Default reseteaba la configuración global de las pantallas existentes | `INSERT ... DEFAULT VALUES` sin heredar settings | **Corregido**: migración `20261224120000_channel_default_inherits_settings` (verificada con test) |
| 6 | Puertos internos cableados en realtime/stream/health | URLs duplicadas en varios módulos | **Corregido**: `src/lib/internal-endpoints.ts` + puertos por entorno en `mini-services/stream-service` |
| 7 | Los scripts de deploy no se validaban en CI | No había gate | **Corregido**: `deploy/proxmox/verify-units.sh` + ShellCheck en `ci.yml` |
| 8 | La documentación de Proxmox omitía el puerto **3003** (Socket.IO) | Tabla desactualizada | **Corregido**: puertos reales + receta de 4 TVs |

## 2. Qué se implementó

- **Autorización de vídeo por pantalla**: token de reproducción HMAC con TTL,
  renovable por la TV con su identidad de pairing
  (`POST /api/screen/stream-token`), y revalidación del derecho de asignación en
  cada petición del proxy FLV. La `streamKey` RTMP nunca viaja al cliente.
- **Precedencia efectiva**: override de pantalla > canal > configuración global,
  resuelta en un módulo determinista y probado.
- **Migración no destructiva** con canal Default heredando settings.
- **Endurecimiento de instalación**: health checks JSON que fallan si un
  servicio no está sano, bun verificado por SHA-256, limpieza de artefactos,
  unidades systemd verificadas sin host Proxmox.
- **Pruebas nuevas**: `safe-path`, `signage-stream-auth`,
  `signage-bundle-version`, `multiscreen-backfill`, `media` (magic bytes/cuota) y
  el flujo HTTP completo de dos fuentes de vídeo distintas con revocación.

## 3. Evidencia ejecutada (PASS/FAIL real, sin maquillar)

| Comprobación | Comando | Resultado |
|---|---|---|
| Lint | `bun run lint` | **PASS** (0 errores) |
| Tipos app + instalador | `bun run typecheck`, `tsc -p tsconfig.installer.json` | **PASS** |
| Suite unitaria/integración local | `bun test` | **996 pass · 32 skip · 0 fail** (1028 tests, 66 archivos) |
| Integración con servidor real | `APP_URL=http://127.0.0.1:3000 bun test tests/integration/signage-api.test.ts` | **9/9 PASS** (incluye 403 al revocar la fuente) |
| E2E Playwright | `bun run test:e2e` | **52/52 PASS** (publisher RTMP real, 304 por ETag, offline, pairing) |
| Build standalone | `bun run build` | **PASS** (con y sin `NODE_ENV` heredado) |
| Stack de producción | `scripts/start.ts` + servicios, puertos por entorno | **PASS**: `/api/health` → `ok`, realtime y stream `ok` |
| ShellCheck | `shellcheck -S warning deploy/proxmox/*.sh deploy/linux/*.sh` | **PASS** |
| Unidades systemd | `bash deploy/proxmox/verify-units.sh` | **PASS** (7/7) |
| Documentación coherente | `bun run docs:check` | **PASS** |

Los 32 skips son bloques de integración que sólo corren con servidor levantado;
se listan explícitamente en la salida de `bun test` (nunca "pasan" en silencio).

## 4. Bloqueos reales (no se declaran como hechos)

1. **Instalación en host Proxmox VE**: no hay PVE accesible desde este entorno.
   Queda preparado `docs/deploy/PROXMOX_CHECKLIST.md` con los pasos y los datos a
   registrar (versión de PVE/Debian, recursos, logs, health, pairing, reinicio).
   La validación equivalente hecha aquí es Debian + systemd + servicios reales.
2. **Publicación en GitHub**: el `GITHUB_TOKEN` de este entorno es de sólo
   lectura (403 `Resource not accessible by integration`) y el PAT guardado en
   `origin` está caducado (`Invalid username or token`). El commit está hecho en
   local, rama `audit/multipantalla-produccion`; falta `git push` + PR:

   ```bash
   git remote set-url origin https://<TOKEN>@github.com/Lean031110/View_LBA.git
   git push -u origin audit/multipantalla-produccion
   ```

3. **Pruebas de carga** (1/2/5/10 pantallas): no medidas en este entorno; no se
   publican cifras sin medirlas.

## 5. Cómo verificar dos pantallas con contenido distinto

1. Panel → *Pantallas*: dos pantallas (`TV-001`, `TV-002`), emparejadas por
   código desde el navegador de cada TV (`http://IP:3000/?view=tv`).
2. *Canales*: opcional; si se usan, cada pantalla puede sobrescribir el canal.
3. En cada pantalla: tema distinto, layout distinto, playlist distinta.
4. *Streaming*: crear dos fuentes RTMP (cada una con su clave) y asignar una a
   cada pantalla. OBS 1 → `rtmp://IP:1935/live/<clave-A>`, OBS 2 →
   `rtmp://IP:1935/live/<clave-B>`.
5. Verificación sin UI:

   ```bash
   curl -s -H "cookie: $SESION" \
     "http://IP:3000/api/screen/config?screenId=TV-001" | jq '.theme.id,.layout.id,.stream.id'
   curl -s -H "cookie: $SESION" \
     "http://IP:3000/api/screen/config?screenId=TV-002" | jq '.theme.id,.layout.id,.stream.id'
   # los tres valores deben diferir
   ```
