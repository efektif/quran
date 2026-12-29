#!/usr/bin/env bash
# Copies the @efektif/sync client from the canonical ui repo (sibling ../ui, or
# UI_REPO=/path/to/ui) into vendor/@efektif/sync. Tests and the relay server
# stay behind: the static export needs neither. Never edit the copy.
# Usage: ./scripts/sync-efektif-sync.sh [--check]   (--check fails on drift)
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="${UI_REPO:-../ui}/packages/sync/src"
DEST="vendor/@efektif/sync"

if [ ! -f "$SRC/index.ts" ]; then
  echo "sync-efektif-sync: no sync package at $SRC (clone efektif/ui beside this repo or set UI_REPO)" >&2
  exit 1
fi

if [ "${1:-}" = "--check" ]; then
  if ! diff -rq --exclude '*.test.ts' --exclude relay "$SRC" "$DEST" >&2; then
    echo "sync-efektif-sync: the copy has drifted from $SRC, run ./scripts/sync-efektif-sync.sh" >&2
    exit 1
  fi
  echo "sync-efektif-sync: $DEST is in sync with $SRC"
  exit 0
fi

mkdir -p "$DEST"
rsync -a --delete --delete-excluded --exclude '*.test.ts' --exclude /relay "$SRC/" "$DEST/"
echo "sync-efektif-sync: synced $DEST from $SRC"
