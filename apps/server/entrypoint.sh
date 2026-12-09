#!/bin/sh
# Prepares /config and /media, then runs the server as PUID:PGID instead of root.
set -e
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" != "0" ]; then
  exec "$@"
fi

for dir in "$KEEPFIN_CONFIG" "$KEEPFIN_MEDIA"; do
  mkdir -p "$dir"
  # An empty folder owned by root is one Docker just made; folders with something in them keep their owner.
  if [ "$PUID" != "0" ] && [ "$(stat -c %u "$dir")" = "0" ] && [ -z "$(ls -A "$dir")" ]; then
    chown "$PUID:$PGID" "$dir" || echo "Keepfin: could not give $dir to user $PUID:$PGID." >&2
  fi
  if ! setpriv --reuid="$PUID" --regid="$PGID" --clear-groups test -w "$dir"; then
    echo "Keepfin: user $PUID:$PGID cannot write to $dir. Set PUID and PGID in compose.yaml to the owner of that folder (run id on the server to see the numbers)." >&2
  fi
done

exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups "$@"
