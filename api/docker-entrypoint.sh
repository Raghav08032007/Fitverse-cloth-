#!/bin/sh
# Render mounts the persistent disk at /app/media, and a new disk can belong to root. Give it to
# the app user once, then run the server as that user (never as root). setpriv is part of
# util-linux, already in the base image.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/media
  [ "$(stat -c %u /app/media)" = "10001" ] || chown -R 10001:10001 /app/media
  export HOME=/home/fitverse
  exec setpriv --reuid=10001 --regid=10001 --init-groups --inh-caps=-all -- "$@"
fi
exec "$@"
