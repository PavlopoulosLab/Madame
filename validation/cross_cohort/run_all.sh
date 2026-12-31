#!/bin/sh
# Everything behind REPORT.md, two processes at a time. Run from validation/: sh cross_cohort/run_all.sh [OUTDIR]
OUT=${1:-build/cross_cohort}; export OUT; mkdir -p "$OUT"
for f in run_main probes solver_check; do ../app/node_modules/.bin/esbuild cross_cohort/$f.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$OUT/$f.mjs" || exit 1; done
Rscript cross_cohort/unfiltered.R "$OUT" || exit 1
step() { printf '%s\n' "$@" | tr '\n' '\0' | xargs -0 -P 2 -n 1 sh -c 'eval "$0" >> "$OUT/log.txt" 2>&1 || echo "failed: $0"'; }
M='node $OUT/run_main.mjs $OUT'; P='node $OUT/probes.mjs $OUT'
step "$M Species lasso" "$M Species enet" "$M Species ridge" "$M Genus lasso" "$M Genus enet" "$M Genus ridge"
step "$M Species forest" "$M Genus forest"
step "$P panels forest" "$P panels lasso" 'Rscript cross_cohort/ref_glmnet.R $OUT' "$P seeds forest" "$P seeds lasso" 'pyenv/bin/python cross_cohort/ref_forest.py $OUT' \
  "$P leak" "$P mix" "$P pairs" "$P penalty" "$P null forest 1 20" "$P null lasso 1 5" "$P null lasso 6 10" "$P null lasso 11 15" 'pyenv/bin/python cross_cohort/duplicates.py' \
  'node $OUT/solver_check.mjs $OUT' 'Rscript cross_cohort/ref_unfiltered.R $OUT'
pyenv/bin/python cross_cohort/tables.py "$OUT"
