#!/bin/sh
# Started as root: give the data folder to PUID:PGID (Unraid's nobody:users), then drop to them.
set -e
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$DATA_DIR"
  chown -R "${PUID:-99}:${PGID:-100}" "$DATA_DIR"
  exec setpriv --reuid="${PUID:-99}" --regid="${PGID:-100}" --clear-groups "$@"
fi
exec "$@"
