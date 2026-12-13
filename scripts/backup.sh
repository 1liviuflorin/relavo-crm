#!/usr/bin/env bash
# Backup logic al bazei de date (format custom pg_dump), cu criptare opțională și sumă de control.
# Uz: DATABASE_ADMIN_URL=postgres://owner:***@host/db [BACKUP_PASSPHRASE=***] ./scripts/backup.sh [director]
set -euo pipefail
: "${DATABASE_ADMIN_URL:?setează DATABASE_ADMIN_URL (rol cu drept de citire pe tot schema)}"
OUT_DIR="${1:-./backups}"; mkdir -p "$OUT_DIR"; STAMP="$(date -u +%Y%m%dT%H%M%SZ)"; FILE="$OUT_DIR/relavo-$STAMP.dump"
pg_dump --format=custom --no-owner --compress=6 --file="$FILE" "$DATABASE_ADMIN_URL"
if [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -in "$FILE" -out "$FILE.enc" && rm "$FILE"; FILE="$FILE.enc"
fi
sha256sum "$FILE" > "$FILE.sha256"; echo "Backup: $FILE ($(du -h "$FILE" | cut -f1))"; cat "$FILE.sha256"
