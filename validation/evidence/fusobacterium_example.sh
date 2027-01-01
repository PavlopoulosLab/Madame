#!/bin/sh
# Writes evidence/fusobacterium_example.tsv with the application's own functions. Run from anywhere.
set -e
cd "$(dirname "$0")/.." && B=$(mktemp -d)
../app/node_modules/.bin/esbuild evidence/fusobacterium_example.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$B/run.mjs"
node "$B/run.mjs" evidence/fusobacterium_example.tsv
rm -rf "$B"
