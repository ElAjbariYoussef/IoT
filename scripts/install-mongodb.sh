#!/usr/bin/env bash
# Installs a user-space MongoDB Community binary (no sudo required).
set -euo pipefail

VERSION="${MONGODB_VERSION:-8.0.40}"
TARGET="${MONGODB_TARGET:-ubuntu2404}"
DEST="$HOME/.local/opt/mongodb-$VERSION"
ARCHIVE="mongodb-linux-x86_64-$TARGET-$VERSION.tgz"
URL="https://fastdl.mongodb.org/linux/$ARCHIVE"

if [ -x "$DEST/bin/mongod" ]; then
  echo "[mongodb] already installed at $DEST"
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "[mongodb] downloading $URL"
curl -fL --retry 3 -o "$TMP/$ARCHIVE" "$URL"
tar -xzf "$TMP/$ARCHIVE" -C "$TMP"
mkdir -p "$HOME/.local/opt"
rm -rf "$DEST"
mv "$TMP/mongodb-linux-x86_64-$TARGET-$VERSION" "$DEST"

echo "[mongodb] installed $("$DEST/bin/mongod" --version | head -1)"
