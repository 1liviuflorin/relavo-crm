#!/usr/bin/env bash
# Test de restaurare: restaurează un backup într-o bază TEMPORARĂ și compară cu sursa. Nu atinge baza de producție.
# Uz: DATABASE_ADMIN_URL=<sursa> DRILL_ADMIN_URL=<server unde se restaurează, baza postgres> ./scripts/restore-drill.sh <fișier.dump|.dump.enc>
set -euo pipefail
FILE="${1:?dă fișierul de backup}"; : "${DATABASE_ADMIN_URL:?}"; : "${DRILL_ADMIN_URL:?}"
sha256sum -c "$FILE.sha256" >/dev/null && echo "✓ suma de control corectă"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"; psql "$DRILL_ADMIN_URL" -qc "drop database if exists $DB with (force)" >/dev/null 2>&1 || true' EXIT
DUMP="$FILE"; if [[ "$FILE" == *.enc ]]; then : "${BACKUP_PASSPHRASE:?}"; DUMP="$TMP/x.dump"; openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$FILE" -out "$DUMP"; fi
DB="relavo_drill_$(date +%s)"; psql "$DRILL_ADMIN_URL" -qc "create database $DB" >/dev/null
DRILL_DB_URL="${DRILL_ADMIN_URL%/*}/$DB"
pg_restore --no-owner --dbname="$DRILL_DB_URL" "$DUMP" 2>"$TMP/restore.log" || { echo "pg_restore a raportat avertismente:"; head -5 "$TMP/restore.log"; }
Q="select (select count(*) from organizations), (select count(*) from companies), (select count(*) from opportunities), (select count(*) from quotes), (select count(*) from quote_acceptances), (select count(*) from audit_logs), (select count(*) from pg_policies where schemaname='public'), (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity)"
A="$(psql "$DATABASE_ADMIN_URL" -Atc "$Q")"; B="$(psql "$DRILL_DB_URL" -Atc "$Q")"
echo "sursă : $A"; echo "restaurat: $B"
[[ "$A" == "$B" ]] && echo "✓ date și politici RLS identice după restaurare" || { echo "✗ DIFERENȚE după restaurare"; exit 1; }
