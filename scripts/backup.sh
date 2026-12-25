#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${BACKUP_DIR:?Choose a private directory outside the source tree}"
: "${PGDATABASE:?Set PGDATABASE and use libpq environment variables or a service file}"
mkdir -p "$BACKUP_DIR"
tmp=$(mktemp "$BACKUP_DIR/.baresto.XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
pg_dump --format=custom --no-owner --file="$tmp"
pg_restore --list "$tmp" >/dev/null
out="$BACKUP_DIR/baresto-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
mv "$tmp" "$out"
printf '%s\n' "$out"
