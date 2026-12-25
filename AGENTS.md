<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# ViewLBA — conocimiento del repositorio

Plataforma de cartelería digital local (LAN) para restaurantes. Stack fijo:
Next.js + React, Prisma/SQLite, Socket.IO (mini-service realtime), RTMP/HTTP-FLV
(mini-service stream). No migrar de framework/DB/ORM sin justificación técnica.

## Comandos

- `bun run lint` · `bun run typecheck`
- `bun test` (unitarios; integración se omite si no hay servidor)
- `bun run build` (standalone en `.next/standalone`)
- `bun run db:deploy` (migraciones) · `bun prisma/seed.ts`
- `bun scripts/site-backup.ts` · `bun scripts/site-restore.ts --file X --confirm`

## Motor multipantalla (v3.3)

- Resolución pura: `src/lib/signage/resolve.ts` (precedencia pantalla > canal > default).
- Publicación: `src/lib/signage/bundle.ts` + `GET /api/screen/config` (token de pairing).
- Validación: `src/lib/signage/validate.ts` (widgets declarativos, sin HTML/JS).
- Player: `TvDisplay` + `LayoutRenderer`/`WidgetRenderer`; cache offline en localStorage.
- Streams por fuente: `StreamSource` + `/api/stream/source/[id]/live.flv?t=<HMAC>`.
- Docs: `docs/architecture/MULTISCREEN.md`, `docs/deploy/PROXMOX_LXC.md`.

## Reglas

- La identidad de pantalla se deriva SIEMPRE del token; nunca de un screenId del cliente.
- Nunca serializar `streamKey`, `tokenHash` ni secretos al navegador.
- Layout en borrador no se publica; los cambios de zonas vuelven a borrador.
- Migraciones no destructivas; conservar datos/pairing existentes.
- Proxmox: instalar en LXC Debian 12/13 no privilegiado, nunca en el host.

## Verificación y trampas conocidas (aprendido)

- El standalone hace `process.chdir(.next/standalone)`: sin rutas absolutas,
  DB/medios acaban DENTRO del artefacto. Producción arranca con
  `bun scripts/start.ts` (fija HOSTNAME=0.0.0.0 y rutas persistentes) y
  `bun run build` purga `db/ upload/ backups/ logs/ tmp/ .git .env` del standalone.
- Suite completa (job `quality`): `bun test` SIN servidor en :3000
  (824 pass / 31 skip visibles de integración). Con servidor propio en :3000
  los tests de integración dejan de saltar y fallan por estado trial/cuota.
- Integración como CI: `DATABASE_URL="file:../db/e2e.db" bun scripts/e2e-setup.ts`
  (activa licencia E2E y usuarios demo) + `next dev` con
  `LOGIN_RATE_LIMIT_IP_MAX=500` y claves VIEWLBA_* de test. Sin ese env el
  rate limit por IP (12/5min) tumba los logins siguientes (429 en cascada).
- `themes-gating` y `license-api` levantan su propio `next dev` en 3302/3300:
  hay que parar el servidor de :3000 antes (Next 16 rechaza dos dev en el repo).
- Dedup de subidas: si `MediaAsset` existe pero el fichero no (restore de DB sin
  medios), `/api/upload` re-escribe el mismo `storageKey` en vez de dar 404.
- Push/PR: el `GITHUB_TOKEN` de este entorno es de solo lectura
  (`git push` → 403, API refs → 403). GUARDIAN_GITHUB_TOKEN y
  OH_GIT_CREDENTIAL_* devuelven 401 (caducados).

## Build / instalación (hallazgos 2026-12-24)

- **`NODE_ENV=development` rompe `next build`**: si el shell que invoca el build
  lo exporta (imágenes Docker, tmux, pm2), Next 16 falla al prerenderizar `/` y
  `/_global-error` con `TypeError: Cannot read properties of null (reading
  'useContext')`. `scripts/build.ts` ya fuerza `NODE_ENV=production` para el
  hijo. Síntoma exacto y reproducible: el mismo árbol compila bien con
  `NODE_ENV=production bun run build` y falla sin él.
- **Stack de producción reproducible en local** (equivalente al instalador):
  ```bash
  NODE_ENV=production PORT=3100 REALTIME_PORT=3203 STREAM_CONTROL_PORT=8200 \
  RTMP_PORT=2935 HTTP_FLV_PORT=8201 REALTIME_INTERNAL_PORT=3204 \
    bash -c 'bun mini-services/realtime-service/index.ts &
              bun mini-services/stream-service/index.ts &
              sleep 4; exec bun scripts/start.ts'
  curl -s localhost:3100/api/health   # → status ok, realtime.ok, stream.ok
  ```
  Todos los puertos internos salen de variables de entorno
  (`src/lib/internal-endpoints.ts`); nada cableado.
- **Unidades systemd**: son plantillas con `__APP_DIR__`, `__USER__`, etc.
  `deploy/proxmox/verify-units.sh` las renderiza en un tempdir y corre
  `systemd-analyze verify` (CI lo ejecuta junto a ShellCheck). Un `ExecStart`
  inexistente o una ruta no absoluta se detecta antes de tocar el servidor.
- **E2E Playwright**: requiere `ffmpeg` en PATH (publisher RTMP real del
  escenario #14). `bunx playwright install chromium` + `bun run test:e2e`
  (52 tests, `scripts/e2e-setup.ts` resetea `db/e2e.db`).
- **Integración con servidor real**: `APP_URL=http://127.0.0.1:3000 bun test
  tests/integration/signage-api.test.ts` — sin servidor esos bloques se OMITEN
  (37 skips visibles en `bun test`). El seed NO crea usuarios (FASE 18): crea
  uno con `bun scripts/init-production.ts` o con `src/lib/auth.hashPassword`.
