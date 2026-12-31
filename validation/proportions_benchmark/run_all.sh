#!/bin/sh
# Everything behind REPORT.md, four processes at a time. Run from this folder: sh run_all.sh OUT
OUT=${1:?output folder}; mkdir -p "$OUT"; rm -f "$OUT"/part*.jsonl "$OUT"/perm*.jsonl
for f in export_genus similarity check_export permute run; do
  ../../app/node_modules/.bin/esbuild $f.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$OUT/$f.mjs" || exit 1
done
node "$OUT/export_genus.mjs" "$OUT" && Rscript fit_templates.R "$OUT" genus && Rscript fit_templates.R "$OUT" species || exit 1
(cd ../consensus_benchmark && Rscript fit_templates.R "$OUT") || exit 1   # 16S templates; OUT must be an absolute path
node "$OUT/similarity.mjs" "$OUT" > similarity.tsv || exit 1
node "$OUT/check_export.mjs" "$OUT" && Rscript check.R "$OUT" || exit 1
for job in permute run; do
  for i in 0 1 2 3; do (node "$OUT/$job.mjs" "$OUT" $i 4 || touch "$OUT/failed") & done; wait
done
[ -e "$OUT/failed" ] && { echo "a part failed"; exit 1; }
node summarise.mjs "$OUT" && node figure.mjs && Rscript replicate.R "$OUT"
