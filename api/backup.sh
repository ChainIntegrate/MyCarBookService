#!/usr/bin/env bash
# CarTrace API's nightly local backup (cartrace-api-backup.timer): a dated, root-only archive of the service's data
# (/var/lib/cartrace-api: the owners' logbook keys, the list of stored files, the daily counters) and of its secrets
# (/etc/cartrace-api: the VIN key, the sessions' key, the node's and the account service's keys), kept in
# /var/backups/cartrace-api, the latest 30. It protects against a deletion or a broken file on this server, not against
# losing the server: the VIN key also needs its copy off the server (api/README.md).
#
# Paths can be changed for a test: DATA_DIR, ETC_DIR, BACKUP_DIR, KEEP.
set -euo pipefail
DATA_DIR="${DATA_DIR:-/var/lib/cartrace-api}"
ETC_DIR="${ETC_DIR:-/etc/cartrace-api}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/cartrace-api}"
KEEP="${KEEP:-30}"

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
out="$BACKUP_DIR/cartrace-api-$stamp.tar.gz"
tmp="$out.tmp"
# Paths relative to /, so a restore is "tar -xzf <file> -C /" (see api/README.md).
tar -czf "$tmp" -C / "${DATA_DIR#/}" "${ETC_DIR#/}"
# The archive must open and hold the logbook keys' folder when it exists.
tar -tzf "$tmp" > /dev/null
if [ -d "$DATA_DIR/keys" ]; then tar -tzf "$tmp" | grep -q "^${DATA_DIR#/}/keys/" ; fi
mv "$tmp" "$out"
chmod 600 "$out"
# The latest $KEEP archives stay.
ls -1t "$BACKUP_DIR"/cartrace-api-*.tar.gz | tail -n +"$((KEEP + 1))" | xargs -r rm -f
keys=$( [ -d "$DATA_DIR/keys" ] && find "$DATA_DIR/keys" -name '*.json' | wc -l || echo 0 )
echo "backup $out ($(du -h "$out" | cut -f1)), logbook keys: $keys, archives kept: $(ls -1 "$BACKUP_DIR"/cartrace-api-*.tar.gz | wc -l)"
