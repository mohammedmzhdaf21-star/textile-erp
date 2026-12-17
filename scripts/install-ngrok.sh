#!/usr/bin/env bash
# Install ngrok agent v3 into deploy/bin/ngrok (gitignored).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN_DIR="$ROOT/deploy/bin"
BIN="$BIN_DIR/ngrok"

mkdir -p "$BIN_DIR"

if [[ -x "$BIN" ]]; then
  ver="$("$BIN" version 2>/dev/null || true)"
  if [[ "$ver" == ngrok\ version\ 3.* ]]; then
    echo "install-ngrok: already present ($ver)"
    exit 0
  fi
fi

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) NGARCH=amd64 ;;
  aarch64|arm64) NGARCH=arm64 ;;
  *)
    echo "install-ngrok: ERROR unsupported arch: $ARCH" >&2
    exit 1
    ;;
esac

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

echo "install-ngrok: downloading ngrok v3 stable (linux-${NGARCH})"
curl -fsSL "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-${NGARCH}.tgz" \
  -o "$TMP/ngrok.tgz"
tar -xzf "$TMP/ngrok.tgz" -C "$TMP"
install -m 755 "$TMP/ngrok" "$BIN"
echo "install-ngrok: OK — $("$BIN" version)"
