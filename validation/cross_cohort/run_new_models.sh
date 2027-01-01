#!/bin/sh
# Section 9 of REPORT.md, two processes at a time. Run from validation/: sh cross_cohort/run_new_models.sh [OUTDIR]
OUT=${1:-build/cross_cohort}; export OUT; mkdir -p "$OUT"
../app/node_modules/.bin/esbuild cross_cohort/new_models.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$OUT/new_models.mjs" || exit 1
Rscript cross_cohort/unfiltered.R "$OUT" || exit 1
NEW="svm_linear svm_rbf boosting"; ALL="lasso enet ridge forest $NEW"
{ for m in $ALL; do for s in 1 2 3 4 5; do echo "loso $m $s"; done; echo "matrix $m"; done
  for m in $NEW; do for p in 1 5 9 13 17; do echo "null $m $p $((p + 3))"; done; done; } |
  xargs -P 2 -I{} sh -c 'node "$OUT/new_models.mjs" "$OUT" {} >> "$OUT/new_log.txt" 2>&1 || echo "failed: {}"'
node "$OUT/new_models.mjs" "$OUT" tables > "$OUT/new_tables.md" && ${PYTHON:-pyenv/bin/python} -I cross_cohort/ref_new_models.py "$OUT"
