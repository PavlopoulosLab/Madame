#!/bin/sh
# The local half of the comparison: inputs, MADAME (two runs), R, the exported script, the tables. Needs app/node_modules and validation/Rlib.
set -e
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/ma_compare.XXXXXX")
trap 'code=$?; [ $code -eq 0 ] || cat "$work/log" >&2; rm -rf "$work"' EXIT  # messages of node and R are shown only after an error
python3 scripts/prepare_inputs.py
../../app/node_modules/.bin/esbuild scripts/run_madame.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$work/run.mjs"
node "$work/run.mjs" "$PWD" "$PWD/results/madame" "$work/exports" 2>> "$work/log"
node "$work/run.mjs" "$PWD" "$work/second" "$work/exports_second" 2>> "$work/log"
for f in "$work"/second/*; do cmp "$f" "results/madame/$(basename "$f")"; done
diff -r "$work/exports" "$work/exports_second"
echo "MADAME: two runs identical ($(ls "$work/second" | wc -l | tr -d ' ') result files, and the exports)"
{ printf 'MADAME commit %s, files of app/src/lib changed since then: ' "$(git rev-parse --short HEAD)"; git status --porcelain ../../app/src/lib | wc -l | tr -d ' '; } > results/madame/version.txt
Rscript scripts/reference.R
Rscript scripts/check_export.R "$work/exports" results/madame >> "$work/log" 2>&1
[ ! -d results/microbiomeanalyst ] || Rscript scripts/explain.R > /dev/null  # the server run itself cannot be repeated by a script
python3 scripts/compare.py
