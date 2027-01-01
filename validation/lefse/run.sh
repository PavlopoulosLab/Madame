#!/usr/bin/env bash
# Repeat the LEfSe comparison (R with MASS, the Python of validation/pyenv and the app's node_modules; about 10 minutes). Intermediate tables go to validation/build/lefse.
set -euo pipefail
cd "$(dirname "$0")/.."
SEEDS=${1:-400}
for f in export madame exact causes large one_kingdom; do
  ../app/node_modules/.bin/esbuild "lefse/$f.ts" --bundle --platform=node --format=esm --log-level=warning --outfile="build/lefse_$f.mjs"
done
node ../app/scripts/fetch_examples.mjs
node build/lefse_export.mjs ../app/.cache/examples build/lefse
Rscript lefse/reference.R build/lefse "$SEEDS"
node build/lefse_madame.mjs build/lefse "$SEEDS" after
Rscript lefse/compare.R build/lefse after lefse/after.tsv
node build/lefse_exact.mjs build/lefse lefse/exact.tsv
node build/lefse_causes.mjs build/lefse lefse/causes.tsv
node build/lefse_one_kingdom.mjs build/lefse lefse/one_kingdom.tsv
node build/lefse_madame.mjs build/lefse "$SEEDS" after dietswap_3v3,dietswap_21v4,crc_88v5
pyenv/bin/python lefse/reference.py build/lefse 100 lefse/second_reference.tsv
node build/lefse_large.mjs
