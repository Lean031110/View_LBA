#!/usr/bin/env bash
# ============================================================================
# ViewLBA — Instalador DENTRO del contenedor Debian LXC
# ============================================================================
# Uso (como root DENTRO del CT):
#   bash install-in-ct.sh --from-checkout /root/viewlba-install/src
#   bash install-in-ct.sh --artifact /root/viewlba-3.2.3.tar.gz --sha256 <hash>
#   bash install-in-ct.sh --upgrade --from-checkout /root/viewlba-install/src
#
# Opciones:
#   --from-checkout DIR   Construye desde un checkout local (reproducible)
#   --artifact FILE|URL   Paquete .tar.gz de la app (con node_modules y .next)
#   --sha256 HASH         SHA-256 OBLIGATORIO con --artifact
#   --upgrade             Actualización: backup previo + swap + rollback
#   --version X.Y.Z       Exige que la versión instalada coincida
#   --no-start            Instala sin arrancar servicios (diagnóstico)
#
# Idempotente: conserva datos, secretos y no rota claves al reinstalar.
# No imprime secretos. No expone servicios fuera de la LAN.
# ============================================================================
set -euo pipefail

APP_DIR="/opt/viewlba"
DATA_DIR="/var/lib/viewlba"
LOG_DIR="/var/log/viewlba"
ENV_FILE="/etc/viewlba.env"
SERVICE_USER="viewlba"
BUN_VERSION="${BUN_VERSION:-1.4.2}"
APP_PORT="${APP_PORT:-3000}"
# Puertos CANÓNICOS del motor (deben coincidir con los mini-servicios):
#   · realtime  : 3003 socket.io (navegadores/TVs) y 3004 API interna (loopback)
#   · streaming : 1935 RTMP ingest (OBS) · 8000 HTTP-FLV (proxy Next) · 8100 control interno
REALTIME_PORT=3003
REALTIME_INTERNAL_PORT=3004
STREAM_CONTROL_PORT=8100
RTMP_PORT=1935
HTTP_FLV_PORT=8000

CHECKOUT=""
ARTIFACT=""
SHA256=""
UPGRADE=0
NO_START=0
WANT_VERSION=""

RED=$'\033[31m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; BOLD=$'\033[1m'; NC=$'\033[0m'
say()  { printf '%s✓%s %s\n' "$GREEN" "$NC" "$*"; }
warn() { printf '%s⚠%s %s\n' "$YELLOW" "$NC" "$*"; }
die()  { printf '%s✗ %s%s\n' "$RED" "$*" "$NC" >&2; exit 1; }
step() { printf '\n%s▶ %s%s\n' "$BOLD" "$*" "$NC"; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-checkout) CHECKOUT="${2:-}"; shift 2 ;;
    --artifact) ARTIFACT="${2:-}"; shift 2 ;;
    --sha256) SHA256="${2:-}"; shift 2 ;;
    --version) WANT_VERSION="${2:-}"; shift 2 ;;
    --upgrade) UPGRADE=1; shift ;;
    --no-start) NO_START=1; shift ;;
    -h|--help) sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Opción desconocida: $1" ;;
  esac
done

[[ $EUID -eq 0 ]] || die "Ejecuta como root dentro del contenedor."
[[ -n "$CHECKOUT" || -n "$ARTIFACT" ]] || die "Indica --from-checkout DIR o --artifact FILE|URL --sha256 HASH"

# ---------------------------------------------------------------- 1. sistema
step "Comprobando el sistema"
[[ -r /etc/os-release ]] || die "No es un sistema Debian"
# shellcheck disable=SC1091
. /etc/os-release
[[ "${ID:-}" == "debian" ]] || die "Se requiere Debian (detectado: ${ID:-?})"
case "${VERSION_ID:-}" in
  12|13) say "Debian ${VERSION_ID} (${PRETTY_NAME})" ;;
  *) die "Debian 12/13 soportado (detectado: ${VERSION_ID:-?})" ;;
esac
[[ "$(ps -p 1 -o comm= 2>/dev/null)" == "systemd" ]] || die "systemd debe ser PID 1 (LXC sin systemd no soportado)"
case "$(uname -m)" in
  x86_64|aarch64) say "Arquitectura $(uname -m)" ;;
  *) die "Arquitectura no soportada: $(uname -m)" ;;
esac

MEM_MB=$(( $(awk '/MemTotal/{print $2}' /proc/meminfo) / 1024 ))
[[ "$MEM_MB" -ge 1024 ]] || die "RAM insuficiente: ${MEM_MB} MB (mínimo 1024 MB, recomendado 2048)"
FREE_GB=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
[[ "${FREE_GB:-0}" -ge 4 ]] || die "Espacio insuficiente: ${FREE_GB} GB libres (mínimo 4 GB)"
say "Recursos: ${MEM_MB} MB RAM · ${FREE_GB} GB libres"

# ---------------------------------------------------------------- 2. dependencias
step "Instalando dependencias del sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  ca-certificates curl openssl rsync sqlite3 ffmpeg unzip tar jq procps iproute2 >/dev/null
say "Dependencias instaladas"

ensure_bun() {
  local current=""
  if command -v bun >/dev/null 2>&1; then current="$(bun --version 2>/dev/null || true)"; fi
  if [[ "$current" == "$BUN_VERSION" ]]; then
    say "bun $BUN_VERSION ya instalado"
    return
  fi
  local arch zip base tmp expected
  case "$(uname -m)" in
    x86_64) arch="x64" ;;
    aarch64) arch="aarch64" ;;
    *) die "Arquitectura sin binario de bun" ;;
  esac
  zip="bun-linux-${arch}.zip"
  base="https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}"
  tmp="$(mktemp -d)"
  say "Descargando bun v${BUN_VERSION} (${zip})"
  curl -fsSL --retry 3 -o "$tmp/$zip" "$base/$zip" || die "No se pudo descargar bun (¿sin salida a Internet?)"
  # Verificación de integridad con el manifiesto OFICIAL del mismo release
  if curl -fsSL -o "$tmp/SHASUMS256.txt" "$base/SHASUMS256.txt"; then
    expected="$(awk -v f="$zip" '$2==f {print $1}' "$tmp/SHASUMS256.txt" | head -1)"
    if [[ -n "$expected" ]]; then
      echo "$expected  $tmp/$zip" | sha256sum -c - >/dev/null || die "SHA-256 de bun NO coincide"
      say "SHA-256 de bun verificado"
    else
      [[ "${VIEWLBA_ALLOW_UNVERIFIED_BUN:-0}" == "1" ]] \
        || die "El release de bun no publica checksum para $zip. Verifica el binario a mano o exporta VIEWLBA_ALLOW_UNVERIFIED_BUN=1 (bajo tu responsabilidad)."
      warn "bun SIN verificación de checksum (VIEWLBA_ALLOW_UNVERIFIED_BUN=1)"
    fi
  else
    [[ "${VIEWLBA_ALLOW_UNVERIFIED_BUN:-0}" == "1" ]] \
      || die "No se pudo descargar SHASUMS256.txt de bun (integridad no verificable). Reintenta o exporta VIEWLBA_ALLOW_UNVERIFIED_BUN=1."
    warn "bun SIN verificación de checksum (VIEWLBA_ALLOW_UNVERIFIED_BUN=1)"
  fi
  unzip -q -o "$tmp/$zip" -d "$tmp"
  install -m 0755 "$tmp/bun-linux-${arch}/bun" /usr/local/bin/bun
  rm -rf "$tmp"
  [[ "$(bun --version)" == "$BUN_VERSION" ]] || die "bun instalado no coincide con la versión fijada ($BUN_VERSION)"
  say "bun $BUN_VERSION instalado en /usr/local/bin/bun"
}
ensure_bun

# ---------------------------------------------------------------- 3. usuario y layout
step "Preparando usuario y directorios persistentes"
if id "$SERVICE_USER" >/dev/null 2>&1; then
  say "Usuario '$SERVICE_USER' ya existe"
else
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin --user-group "$SERVICE_USER"
  say "Usuario de sistema '$SERVICE_USER' creado"
fi
install -d -m 0750 -o "$SERVICE_USER" -g "$SERVICE_USER" \
  "$DATA_DIR" "$DATA_DIR/db" "$DATA_DIR/media" "$DATA_DIR/themes" "$DATA_DIR/backups" "$DATA_DIR/data"
install -d -m 0750 -o "$SERVICE_USER" -g "$SERVICE_USER" "$LOG_DIR"
install -d -m 0755 "$APP_DIR"
say "Datos persistentes en $DATA_DIR (fuera del código reemplazable)"

# ---------------------------------------------------------------- 4. entorno/secretos
step "Configurando entorno y secretos (idempotente)"
ensure_env() {
  local key="$1" value="$2"
  if ! grep -qE "^${key}=" "$ENV_FILE" 2>/dev/null; then
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
    return 0
  fi
  return 1
}
if [[ ! -f "$ENV_FILE" ]]; then
  umask 077
  {
    echo "# ViewLBA — entorno de producción (root:600). NO versionar."
    echo "# Generado por install-in-ct.sh el $(date -Is)"
  } > "$ENV_FILE"
fi
chmod 600 "$ENV_FILE"
chown root:root "$ENV_FILE"
ADDED=0
ensure_env AUTH_SECRET "$(openssl rand -hex 32)" && ADDED=1
ensure_env REALTIME_TOKEN "$(openssl rand -hex 24)" && ADDED=1
ensure_env DATABASE_URL "file:$DATA_DIR/db/custom.db" && ADDED=1
ensure_env MEDIA_DIR "$DATA_DIR/media" && ADDED=1
ensure_env BACKUP_DIR "$DATA_DIR/backups" && ADDED=1
ensure_env THEME_DIR "$DATA_DIR/themes" && ADDED=1
ensure_env LOG_DIR "$LOG_DIR" && ADDED=1
ensure_env NODE_ENV "production" && ADDED=1
ensure_env PORT "$APP_PORT" && ADDED=1
ensure_env HOSTNAME "0.0.0.0" && ADDED=1
ensure_env REALTIME_PORT "$REALTIME_PORT" && ADDED=1
ensure_env REALTIME_INTERNAL_PORT "$REALTIME_INTERNAL_PORT" && ADDED=1
ensure_env RTMP_PORT "$RTMP_PORT" && ADDED=1
ensure_env HTTP_FLV_PORT "$HTTP_FLV_PORT" && ADDED=1
ensure_env STREAM_CONTROL_PORT "$STREAM_CONTROL_PORT" && ADDED=1
if [[ "$ADDED" == "1" ]]; then say "Secretos generados (no se muestran)"; else say "Entorno existente conservado (secretos intactos)"; fi

# ---------------------------------------------------------------- 5. preparar release
NEW_DIR="${APP_DIR}.new"
PREV_DIR="${APP_DIR}.prev"
rm -rf "$NEW_DIR"
mkdir -p "$NEW_DIR"

if [[ -n "$CHECKOUT" ]]; then
  step "Preparando código desde checkout: $CHECKOUT"
  [[ -f "$CHECKOUT/package.json" ]] || die "El checkout no contiene package.json"
  rsync -a --delete \
    --exclude node_modules --exclude .next --exclude .git --exclude db --exclude upload \
    --exclude backups --exclude .env --exclude '*.db' \
    "$CHECKOUT"/ "$NEW_DIR"/
  if [[ -n "$WANT_VERSION" && -f "$NEW_DIR/VERSION" ]]; then
    [[ "$(tr -d '[:space:]' < "$NEW_DIR/VERSION")" == "$WANT_VERSION" ]] || die "El checkout no es la versión $WANT_VERSION"
  fi
  say "Código copiado ($(tr -d '[:space:]' < "$NEW_DIR/VERSION" 2>/dev/null || echo '?'))"

  step "Instalando dependencias y generando Prisma"
  ( cd "$NEW_DIR" && bun install --frozen-lockfile ) || die "bun install falló"
  ( cd "$NEW_DIR" && bunx prisma generate ) || die "prisma generate falló"

  step "Compilando la aplicación (standalone)"
  ( cd "$NEW_DIR" && bun run build ) || die "El build falló"
  say "Build completado"
else
  step "Preparando artefacto: $ARTIFACT"
  if [[ "$ARTIFACT" == http://* || "$ARTIFACT" == https://* ]]; then
    [[ -n "$SHA256" ]] || die "--artifact URL requiere --sha256 (no se acepta 'latest' sin integridad)"
    TMP_ART="$(mktemp -d)/app.tar.gz"
    curl -fsSL --retry 3 -o "$TMP_ART" "$ARTIFACT" || die "No se pudo descargar el artefacto"
    ARTIFACT="$TMP_ART"
  fi
  [[ -f "$ARTIFACT" ]] || die "Artefacto no encontrado: $ARTIFACT"
  [[ -n "$SHA256" ]] || die "--artifact requiere --sha256 <hash> para verificar procedencia"
  echo "$SHA256  $ARTIFACT" | sha256sum -c - >/dev/null || die "SHA-256 del artefacto NO coincide"
  say "SHA-256 del artefacto verificado"
  tar -xzf "$ARTIFACT" -C "$NEW_DIR" || die "No se pudo extraer el artefacto"
  [[ -f "$NEW_DIR/package.json" ]] || die "Artefacto inválido: falta package.json"
  if [[ -n "$WANT_VERSION" && -f "$NEW_DIR/VERSION" ]]; then
    [[ "$(tr -d '[:space:]' < "$NEW_DIR/VERSION")" == "$WANT_VERSION" ]] || die "El artefacto no es la versión $WANT_VERSION"
  fi
fi

# Caché incremental de Next: único directorio escribible dentro del código
# (ProtectSystem=strict deja el resto de APP_DIR en solo lectura).
install -d -m 0750 -o "$SERVICE_USER" -g "$SERVICE_USER" "$NEW_DIR/.next/cache"

# ---------------------------------------------------------------- 6. unidades systemd
step "Instalando servicios systemd"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UNITS_SRC="$SCRIPT_DIR/systemd"
if [[ ! -d "$UNITS_SRC" ]]; then
  UNITS_SRC="$NEW_DIR/deploy/proxmox/systemd"
fi
[[ -d "$UNITS_SRC" ]] || die "No encuentro las unidades systemd (deploy/proxmox/systemd)"
BUN_BIN="$(command -v bun)"
install_unit() {
  local unit="$1"
  [[ -f "$UNITS_SRC/$unit" ]] || return 0
  sed -e "s|__BUN_BIN__|$BUN_BIN|g" \
      -e "s|__APP_DIR__|$APP_DIR|g" \
      -e "s|__DATA_DIR__|$DATA_DIR|g" \
      -e "s|__LOG_DIR__|$LOG_DIR|g" \
      -e "s|__ENV_FILE__|$ENV_FILE|g" \
      -e "s|__USER__|$SERVICE_USER|g" \
      "$UNITS_SRC/$unit" > "/etc/systemd/system/$unit"
}
for unit in viewlba-app.service viewlba-realtime.service viewlba-stream.service \
            viewlba-backup.service viewlba-backup.timer \
            viewlba-maintenance.service viewlba-maintenance.timer; do
  install_unit "$unit"
done
systemctl daemon-reload
say "Unidades instaladas"

# ---------------------------------------------------------------- 7. backup previo (upgrade)
if [[ -d "$APP_DIR" && -f "$APP_DIR/package.json" && "$UPGRADE" == "1" ]]; then
  step "Backup previo a la actualización"
  if runuser -u "$SERVICE_USER" -- env HOME="$DATA_DIR" bash -lc "cd '$APP_DIR' && bun scripts/site-backup.ts" >/tmp/viewlba-prebackup.log 2>&1; then
    say "Backup verificado en $DATA_DIR/backups"
  else
    warn "El backup previo falló; revisa /tmp/viewlba-prebackup.log"
    die "Actualización abortada: sin backup no se toca la instalación"
  fi
fi

# ---------------------------------------------------------------- 8. swap
step "Desplegando la nueva versión"
if [[ -d "$APP_DIR" && -f "$APP_DIR/package.json" ]]; then
  systemctl stop viewlba-app.service viewlba-realtime.service viewlba-stream.service 2>/dev/null || true
  rm -rf "$PREV_DIR"
  mv "$APP_DIR" "$PREV_DIR"
  say "Versión anterior conservada en $PREV_DIR"
fi
mv "$NEW_DIR" "$APP_DIR"
chown -R root:root "$APP_DIR"
chmod -R go-w "$APP_DIR"
say "Código desplegado en $APP_DIR"

# ---------------------------------------------------------------- 9. migraciones
step "Aplicando migraciones de base de datos"
if ! runuser -u "$SERVICE_USER" -- env HOME="$DATA_DIR" bash -lc "cd '$APP_DIR' && bunx prisma migrate deploy" >/tmp/viewlba-migrate.log 2>&1; then
  warn "Migración fallida. Log: /tmp/viewlba-migrate.log"
  if [[ -d "$PREV_DIR" ]]; then
    rm -rf "${APP_DIR}.failed"
    mv "$APP_DIR" "${APP_DIR}.failed"
    mv "$PREV_DIR" "$APP_DIR"
    systemctl start viewlba-app.service viewlba-realtime.service viewlba-stream.service 2>/dev/null || true
    die "Rollback aplicado (código anterior restaurado). Restaura la DB desde $DATA_DIR/backups si es necesario."
  fi
  die "Migración fallida y sin versión anterior para rollback"
fi
say "Migraciones aplicadas"

# ---------------------------------------------------------------- 10. arranque
if [[ "$NO_START" == "1" ]]; then
  warn "--no-start: servicios no arrancados"
  exit 0
fi
step "Arrancando servicios"
systemctl enable viewlba-app.service viewlba-realtime.service viewlba-stream.service >/dev/null 2>&1 || true
systemctl restart viewlba-app.service viewlba-realtime.service viewlba-stream.service
systemctl enable --now viewlba-backup.timer >/dev/null 2>&1 || true
systemctl enable --now viewlba-maintenance.timer >/dev/null 2>&1 || true

step "Esperando health checks reales"
HEALTH_OK=0
for _ in $(seq 1 45); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then HEALTH_OK=1; break; fi
  sleep 2
done
if [[ "$HEALTH_OK" != "1" ]]; then
  warn "La app no respondió en 90 s. Diagnóstico:"
  systemctl --no-pager --failed || true
  journalctl -u viewlba-app -n 40 --no-pager || true
  if [[ -d "$PREV_DIR" ]]; then
    systemctl stop viewlba-app.service
    rm -rf "${APP_DIR}.failed"
    mv "$APP_DIR" "${APP_DIR}.failed"
    mv "$PREV_DIR" "$APP_DIR"
    systemctl start viewlba-app.service viewlba-realtime.service viewlba-stream.service || true
    die "Rollback aplicado: la versión nueva no superó el health check"
  fi
  die "La instalación no superó el health check"
fi
say "Aplicación HEALTHY"

# ---------------------------------------------------------------- 10b. health REAL de los mini-servicios
# El resumen NUNCA debe decir "operativo" si realtime/stream están caídos: son
# los que reproducen vídeo y propagan los cambios a las TVs.
step "Verificando mini-servicios (realtime + streaming)"

# Devuelve 0 si el JSON de health cumple el predicado indicado.
# El parser es BUN (ya instalado en el CT): no se asume python3, jq ni curl+sed.
json_health_ok() {
  local url="$1" predicate="$2"
  for _ in $(seq 1 15); do
    if curl -fsS --max-time 2 "$url" 2>/dev/null \
       | "$BUN_BIN" -e "const t = await Bun.stdin.text(); const d = JSON.parse(t || '{}'); if (!($predicate)) process.exit(1);" 2>/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

REALTIME_OK=0
if json_health_ok "http://127.0.0.1:${REALTIME_INTERNAL_PORT}/health" "d.get('ok') is True"; then
  REALTIME_OK=1
  say "Realtime OK (socket.io :${REALTIME_PORT} · API interna :${REALTIME_INTERNAL_PORT})"
else
  warn "Realtime NO responde en :${REALTIME_INTERNAL_PORT}/health"
fi

STREAM_OK=0
STREAM_RTMP=0
STREAM_FLV=0
if json_health_ok "http://127.0.0.1:${STREAM_CONTROL_PORT}/health" "d.get('ok') is True"; then
  STREAM_OK=1
  json_health_ok "http://127.0.0.1:${STREAM_CONTROL_PORT}/health" "d.get('rtmpListening') is True" && STREAM_RTMP=1
  json_health_ok "http://127.0.0.1:${STREAM_CONTROL_PORT}/health" "d.get('httpFlvListening') is True" && STREAM_FLV=1
  say "Streaming OK (RTMP :${RTMP_PORT}=${STREAM_RTMP} · HTTP-FLV :${HTTP_FLV_PORT}=${STREAM_FLV})"
else
  warn "Servicio de streaming NO responde en :${STREAM_CONTROL_PORT}/health"
fi

APP_STATUS="$(curl -fsS --max-time 3 "http://127.0.0.1:${APP_PORT}/api/health" 2>/dev/null \
  | "$BUN_BIN" -e "const d = JSON.parse((await Bun.stdin.text()) || '{}'); console.log(d.status ?? '?')" 2>/dev/null || echo "?")"

# Timers de backup/limpieza: si no están activos, el sistema se degrada solo.
TIMERS_OK=1
for t in viewlba-backup.timer viewlba-maintenance.timer; do
  systemctl is-active --quiet "$t" || { TIMERS_OK=0; warn "$t no está activo"; }
done
[[ "$TIMERS_OK" == "1" ]] && say "Timers de backup y mantenimiento activos"

if [[ "$REALTIME_OK" != "1" || "$STREAM_OK" != "1" || "$TIMERS_OK" != "1" ]]; then
  echo
  warn "Diagnóstico de servicios caídos:"
  systemctl --no-pager --failed || true
  journalctl -u viewlba-realtime -u viewlba-stream -n 40 --no-pager || true
  die "Instalación INCOMPLETA: la app está desplegada pero no todos los servicios están sanos (estado ${APP_STATUS}). Corrige el fallo y repite el instalador (es idempotente)."
fi

# ---------------------------------------------------------------- 11. resumen
LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo
printf '%s════════════════════════════════════════════════════════════%s\n' "$BOLD" "$NC"
say "ViewLBA instalado y operativo"
echo "  Versión:   $(tr -d '[:space:]' < "$APP_DIR/VERSION" 2>/dev/null || echo '?')"
echo "  Panel:     http://${LAN_IP:-<IP-LAN>}:${APP_PORT}/admin"
echo "  TV:        http://${LAN_IP:-<IP-LAN>}:${APP_PORT}/?view=tv"
echo "  Health:    ${APP_STATUS} (GET /api/health)"
echo "  Realtime:  OK (socket.io :${REALTIME_PORT} · interno :${REALTIME_INTERNAL_PORT})"
echo "  Streaming: OK (RTMP :${RTMP_PORT} · HTTP-FLV :${HTTP_FLV_PORT} · control interno :${STREAM_CONTROL_PORT})"
echo
echo "  Servicios: systemctl status viewlba-app viewlba-realtime viewlba-stream"
echo "  Logs:      journalctl -u viewlba-app -f"
echo "  Backup:    systemctl start viewlba-backup.service"
echo "  Datos:     $DATA_DIR (DB, medios, temas, backups)"
echo "  Entorno:   $ENV_FILE (root:600, secretos NO se imprimen)"
printf '%s════════════════════════════════════════════════════════════%s\n' "$BOLD" "$NC"
echo
echo "Primeros pasos:"
echo "  1) Crear el primer administrador:"
echo "     runuser -u $SERVICE_USER -- bash -lc 'cd $APP_DIR && bun scripts/init-production.ts'"
echo "  2) Abrir http://${LAN_IP:-<IP-LAN>}:${APP_PORT}/admin y emparejar las TVs."
echo "  3) Abrir puertos SOLO en la LAN: ${APP_PORT}/tcp y ${RTMP_PORT}/tcp (si usas OBS)."
