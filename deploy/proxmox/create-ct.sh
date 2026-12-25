#!/usr/bin/env bash
# ============================================================================
# ViewLBA — Crear un contenedor Debian LXC en Proxmox VE (host)
# ============================================================================
# Uso (EN EL HOST PROXMOX, como root):
#   bash deploy/proxmox/create-ct.sh [opciones]
#
#   --ctid N            CTID (por defecto: siguiente libre)
#   --hostname NAME     hostname del CT (viewlba)
#   --cores N           vCPU (2)
#   --ram MB            RAM en MB (2048)
#   --disk GB           disco raíz en GB (8)
#   --bridge NAME       bridge (vmbr0)
#   --ip dhcp|CIDR      IP (dhcp) p. ej. 192.168.1.50/24
#   --gw IP             gateway (si IP estática)
#   --dns IP            DNS (1.1.1.1)
#   --storage NAME      storage del rootfs (local-lvm)
#   --template NAME     plantilla Debian 12/13 (auto)
#   --unprivileged 1|0  contenedor no privilegiado (1 por defecto)
#   --yes               sin confirmación interactiva
#   --install-args "…"  argumentos extra para install-in-ct.sh
#
# NO modifica firewall, repositorios ni storage del host. Solo crea el CT,
# activa autostart y ejecuta el instalador dentro.
# ============================================================================
set -euo pipefail

CTID=""; HOSTNAME_="viewlba"; CORES=2; RAM=2048; DISK=8; BRIDGE="vmbr0"
IPCFG="dhcp"; GW=""; DNS="1.1.1.1"; STORAGE="local-lvm"; TEMPLATE=""
UNPRIV=1; ASSUME_YES=0; INSTALL_ARGS=""

RED=$'\033[31m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; BOLD=$'\033[1m'; NC=$'\033[0m'
say()  { printf '%s✓%s %s\n' "$GREEN" "$NC" "$*"; }
warn() { printf '%s⚠%s %s\n' "$YELLOW" "$NC" "$*"; }
die()  { printf '%s✗ %s%s\n' "$RED" "$*" "$NC" >&2; exit 1; }

usage() { sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --ctid) CTID="${2:-}"; shift 2 ;;
    --hostname) HOSTNAME_="${2:-}"; shift 2 ;;
    --cores) CORES="${2:-}"; shift 2 ;;
    --ram) RAM="${2:-}"; shift 2 ;;
    --disk) DISK="${2:-}"; shift 2 ;;
    --bridge) BRIDGE="${2:-}"; shift 2 ;;
    --ip) IPCFG="${2:-}"; shift 2 ;;
    --gw) GW="${2:-}"; shift 2 ;;
    --dns) DNS="${2:-}"; shift 2 ;;
    --storage) STORAGE="${2:-}"; shift 2 ;;
    --template) TEMPLATE="${2:-}"; shift 2 ;;
    --unprivileged) UNPRIV="${2:-1}"; shift 2 ;;
    --install-args) INSTALL_ARGS="${2:-}"; shift 2 ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    -h|--help) usage ;;
    *) die "Opción desconocida: $1 (usa --help)" ;;
  esac
done

# ---------------------------------------------------------------- 0. host PVE
[[ $EUID -eq 0 ]] || die "Ejecuta como root en el HOST Proxmox."
command -v pveversion >/dev/null 2>&1 || die "No parece un host Proxmox VE (falta pveversion)."
command -v pct >/dev/null 2>&1 || die "Falta 'pct' (Proxmox VE)."
command -v pvesm >/dev/null 2>&1 || die "Falta 'pvesm' (Proxmox VE)."
PVE_VERSION="$(pveversion | head -1)"
say "Host: $PVE_VERSION"

[[ "$UNPRIV" == "0" || "$UNPRIV" == "1" ]] || die "--unprivileged debe ser 0 o 1"
[[ "$CORES" =~ ^[0-9]+$ ]] || die "--cores inválido"
[[ "$RAM" =~ ^[0-9]+$ ]] || die "--ram inválido"
[[ "$DISK" =~ ^[0-9]+$ ]] || die "--disk inválido"

# ---------------------------------------------------------------- 1. CTID libre
if [[ -z "$CTID" ]]; then
  CTID=100
  while pct status "$CTID" >/dev/null 2>&1; do CTID=$((CTID + 1)); done
fi
pct status "$CTID" >/dev/null 2>&1 && die "El CTID $CTID ya existe. Elige otro con --ctid."
say "CTID libre: $CTID"

# ---------------------------------------------------------------- 2. storage/template
pvesm status --storage "$STORAGE" >/dev/null 2>&1 || die "El storage '$STORAGE' no existe o no está activo (pvesm status)."

if [[ -z "$TEMPLATE" ]]; then
  command -v pveam >/dev/null 2>&1 || die "Falta 'pveam' para listar plantillas."
  # Preferir Debian 13, luego 12
  TEMPLATE="$(pveam list local 2>/dev/null | awk '{print $1}' | grep -E 'debian-13-standard.*amd64' | sort -V | tail -1 || true)"
  [[ -n "$TEMPLATE" ]] || TEMPLATE="$(pveam list local 2>/dev/null | awk '{print $1}' | grep -E 'debian-12-standard.*amd64' | sort -V | tail -1 || true)"
  [[ -n "$TEMPLATE" ]] || die "No hay plantilla Debian 12/13 en 'local'. Descárgala: pveam update && pveam available | grep debian-12 && pveam download local <plantilla>"
fi
# pveam list devuelve "local:vztmpl/xxx.tar.zst"; pct create acepta esa ref
say "Plantilla: $TEMPLATE"

# ---------------------------------------------------------------- 3. resumen + confirmación
NET="name=eth0,bridge=$BRIDGE,ip=$IPCFG"
[[ -n "$GW" ]] && NET="$NET,gw=$GW"
[[ -n "$DNS" ]] && NET="$NET,type=veth"
echo
echo "${BOLD}Resumen del contenedor${NC}"
echo "  CTID:        $CTID"
echo "  Hostname:    $HOSTNAME_"
echo "  Recursos:    ${CORES} vCPU · ${RAM} MB RAM · ${DISK} GB disco"
echo "  Red:         $NET (DNS $DNS)"
echo "  Storage:     $STORAGE"
echo "  Plantilla:   $TEMPLATE"
echo "  Privilegios: $([[ "$UNPRIV" == "1" ]] && echo "NO privilegiado (recomendado)" || echo "PRIVILEGIADO")"
echo
echo "No se modificará el firewall, repositorios ni storage del host."
echo
if [[ "$ASSUME_YES" != "1" ]]; then
  read -r -p "¿Crear el contenedor con esta configuración? [s/N] " ans
  [[ "$ans" =~ ^[sSyY]$ ]] || die "Cancelado por el usuario."
fi

# ---------------------------------------------------------------- 4. crear CT
if [[ "$UNPRIV" == "1" ]]; then UNPRIV_FLAG="--unprivileged 1"; else UNPRIV_FLAG="--unprivileged 0"; fi
# shellcheck disable=SC2086
pct create "$CTID" "$TEMPLATE" \
  --hostname "$HOSTNAME_" \
  --cores "$CORES" \
  --memory "$RAM" \
  --swap "$RAM" \
  --rootfs "$STORAGE:$DISK" \
  --net0 "$NET" \
  --nameserver "$DNS" \
  --features keyctl=1 \
  --onboot 1 \
  --start 1 \
  $UNPRIV_FLAG
say "Contenedor $CTID creado y arrancado (autostart activado)."

# ---------------------------------------------------------------- 5. esperar arranque
echo -n "Esperando al CT"
for _ in $(seq 1 60); do
  if pct exec "$CTID" -- true >/dev/null 2>&1; then echo " ✓"; break; fi
  echo -n "."
  sleep 2
done
pct exec "$CTID" -- true >/dev/null 2>&1 || {
  pct status "$CTID" || true
  die "El CT no responde. Revisa: pct status $CTID ; pct enter $CTID"
}
say "CT operativo"

# ---------------------------------------------------------------- 6. instalar
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ -f "$SCRIPT_DIR/install-in-ct.sh" ]] || die "Falta deploy/proxmox/install-in-ct.sh"

pct exec "$CTID" -- mkdir -p /root/viewlba-install
pct push "$CTID" "$SCRIPT_DIR/install-in-ct.sh" /root/viewlba-install/install-in-ct.sh --perms 700

# `pct push` solo copia ARCHIVOS (no tiene --recursive ni --exclude). El árbol
# del repo se empaqueta en el host y se desempaqueta dentro del CT. Se excluye
# lo reconstruible o privado: node_modules/.next/.git, DB, medios, backups,
# entorno y tests E2E. El instalador vuelve a instalar dependencias y compilar.
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
SRC_TARBALL="$(mktemp -t viewlba-src-XXXXXX.tar.gz)"
CLEAN_TARBALL=1
cleanup_tarball() { if [[ "${CLEAN_TARBALL:-0}" == "1" ]]; then rm -f "$SRC_TARBALL"; fi; }
trap cleanup_tarball EXIT

# Copia de trabajo: nunca se empaqueta el .git del usuario tal cual, y los
# archivos propios del host (DB, medios, .env) no deben viajar al CT.
echo "Empaquetando código fuente de $REPO_ROOT…"
tar -C "$REPO_ROOT" \
  --exclude=./node_modules --exclude=./.next --exclude=./.git \
  --exclude=./db --exclude=./upload --exclude=./backups --exclude=./logs \
  --exclude=./.env --exclude='./*.db' --exclude='./*.db-*' \
  --exclude=./e2e/test-results --exclude=./playwright-report \
  --warning=no-file-changed \
  -czf "$SRC_TARBALL" . || die "No se pudo empaquetar el repositorio"

pct push "$CTID" "$SRC_TARBALL" /root/viewlba-install/src.tar.gz --perms 600
rm -f "$SRC_TARBALL"; CLEAN_TARBALL=0
pct exec "$CTID" -- bash -lc 'mkdir -p /root/viewlba-install/src && tar -xzf /root/viewlba-install/src.tar.gz -C /root/viewlba-install/src && rm -f /root/viewlba-install/src.tar.gz' \
  || die "No se pudo desempaquetar el código dentro del CT"
pct exec "$CTID" -- test -f /root/viewlba-install/src/package.json \
  || die "La copia dentro del CT no contiene package.json (transferencia incompleta)"

echo
say "Ejecutando instalador dentro del CT $CTID…"
# shellcheck disable=SC2086
if ! pct exec "$CTID" -- bash /root/viewlba-install/install-in-ct.sh --from-checkout /root/viewlba-install/src $INSTALL_ARGS; then
  echo
  warn "El instalador falló. Diagnóstico:"
  pct exec "$CTID" -- systemctl --no-pager --failed || true
  pct exec "$CTID" -- journalctl -n 60 --no-pager || true
  die "Instalación incompleta en CT $CTID (el contenedor se conserva para depurar)."
fi

# ---------------------------------------------------------------- 7. resumen
IP_SHOWN="$(pct exec "$CTID" -- hostname -I 2>/dev/null | awk '{print $1}')"
echo
say "ViewLBA instalado en el CT $CTID"
echo "  Panel:  http://${IP_SHOWN:-<IP-del-CT>}:3000/admin"
echo "  TV:     http://${IP_SHOWN:-<IP-del-CT>}:3000/?view=tv"
echo "  Estado: pct exec $CTID -- systemctl status viewlba-app viewlba-realtime viewlba-stream"
echo "  Logs:   pct exec $CTID -- journalctl -u viewlba-app -f"
