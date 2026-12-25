#!/usr/bin/env bash
# ============================================================================
# ViewLBA — Valida las unidades systemd SIN un host Proxmox
# ============================================================================
# Las unidades son plantillas con placeholders (__APP_DIR__, __USER__, …). Este
# script las renderiza en un directorio temporal y ejecuta `systemd-analyze
# verify`, de modo que un error de sintaxis o una directiva inválida se detecta
# en CI antes de tocar el servidor del cliente.
#
# Uso: bash deploy/proxmox/verify-units.sh
# Requiere: systemd-analyze (paquete systemd, presente en cualquier Debian).
# ============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UNITS_DIR="$SCRIPT_DIR/systemd"
[[ -d "$UNITS_DIR" ]] || { echo "No existe $UNITS_DIR" >&2; exit 1; }
command -v systemd-analyze >/dev/null 2>&1 || { echo "Falta systemd-analyze (apt-get install systemd)" >&2; exit 1; }

# Rutas de ejemplo: deben ser ABSOLUTAS y realistas (FHS estándar en el CT)
APP_DIR=/opt/viewlba/app
DATA_DIR=/var/lib/viewlba
LOG_DIR=/var/log/viewlba
ENV_FILE=/etc/viewlba/viewlba.env
SERVICE_USER=viewlba

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# systemd-analyze comprueba que ExecStart exista y sea ejecutable. Se usa un
# stub absoluto: aquí se valida la UNIDAD (directivas, sintaxis, rutas), no el
# binario real de bun, que el instalador verifica con su SHA-256.
mkdir -p "$tmp/bin"
printf '#!/bin/sh\nexit 0\n' > "$tmp/bin/bun"
chmod +x "$tmp/bin/bun"
BUN_BIN="$tmp/bin/bun"

fail=0
for unit in "$UNITS_DIR"/*.service "$UNITS_DIR"/*.timer; do
  [[ -e "$unit" ]] || continue
  name="$(basename "$unit")"
  sed -e "s|__APP_DIR__|$APP_DIR|g" \
      -e "s|__DATA_DIR__|$DATA_DIR|g" \
      -e "s|__LOG_DIR__|$LOG_DIR|g" \
      -e "s|__ENV_FILE__|$ENV_FILE|g" \
      -e "s|__BUN_BIN__|$BUN_BIN|g" \
      -e "s|__USER__|$SERVICE_USER|g" \
      "$unit" > "$tmp/$name"

  if out="$(systemd-analyze verify --man=no "$tmp/$name" 2>&1)"; then
    # systemd-analyze devuelve 0 aunque emita avisos en algunas versiones
    if [[ -n "$out" ]] && grep -qi "fatal error\|bad unit file" <<<"$out"; then
      printf '✗ %s\n%s\n' "$name" "$out"; fail=1
    else
      printf '✓ %s\n' "$name"
      [[ -n "$out" ]] && printf '  (aviso) %s\n' "$(head -3 <<<"$out")"
    fi
  else
    printf '✗ %s\n%s\n' "$name" "$out"; fail=1
  fi
done

exit "$fail"
