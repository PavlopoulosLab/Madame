#!/bin/sh
# Sections 6 to 8 of REPORT.md, two processes at a time. Run from validation/: sh cross_cohort/run_metrics.sh [OUTDIR]
OUT=${1:-build/cross_cohort}; export OUT; mkdir -p "$OUT"
../app/node_modules/.bin/esbuild cross_cohort/metrics.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$OUT/metrics.mjs" || exit 1
Rscript cross_cohort/unfiltered.R "$OUT" || exit 1
step() { printf '%s\n' "$@" | tr '\n' '\0' | xargs -0 -P 2 -n 1 sh -c 'eval "$0" >> "$OUT/metrics_log.txt" 2>&1 || echo "failed: $0"'; }
M='node $OUT/metrics.mjs $OUT'
step "$M fit Species training lasso" "$M fit Species shared lasso" "$M fit Species training enet" "$M fit Species shared enet" "$M fit Species training ridge" "$M fit Species shared ridge" \
  "$M fit Species training forest" "$M fit Species shared forest" "$M fit Genus shared lasso" "$M fit Genus shared enet" "$M fit Genus shared ridge" "$M fit Genus shared forest"
step "$M metrics" "$M proof lasso" "$M proof enet" "$M proof ridge" "$M proof forest" "$M control" "$M source lasso" "$M source forest" "$M seeds forest" "$M seeds lasso"
step 'pyenv/bin/python cross_cohort/ref_metrics.py $OUT' 'Rscript cross_cohort/ref_metrics.R $OUT'
pyenv/bin/python cross_cohort/tables_metrics.py "$OUT"
