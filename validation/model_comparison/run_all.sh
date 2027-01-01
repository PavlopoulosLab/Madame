#!/bin/sh
# Everything behind the REPORT.md of model_comparison, feature_stability and metadata_prediction, three processes at a time (about an hour).
# Run from validation/: sh model_comparison/run_all.sh [OUTDIR]
OUT=${1:-build/model_comparison}; export OUT; mkdir -p "$OUT"
for d in model_comparison feature_stability metadata_prediction; do ../app/node_modules/.bin/esbuild $d/run.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$OUT/$d.mjs" || exit 1; done
M='node $OUT/model_comparison.mjs $OUT'; F='node $OUT/feature_stability.mjs $OUT'; P='node $OUT/metadata_prediction.mjs $OUT'; ALL='lasso enet ridge forest svm_linear svm_rbf boosting'
Rscript cross_cohort/unfiltered.R "$OUT" || exit 1
step() { tr '\n' '\0' | xargs -0 -P 3 -n 1 sh -c 'eval "$0" >> "$OUT/log.txt" 2>&1 || echo "failed: $0"'; }
{ echo "$M metrics"; echo "$M folds kfold table"; echo "$M panel 1 20"
  for m in $ALL; do echo "$M probes $m"; for s in study kfold; do echo "$M folds $s $m"; done; done
  for m in lasso enet ridge forest; do echo "$M reference $m"; done
  for k in $(seq 1 20); do echo "$M subjects $k $k"; echo "$M single $k $k"; done
  for k in $(seq 1 40); do echo "$M null $k $k"; done
  for m in lasso ridge forest boosting; do echo "$F crc $m"; done
  for k in $(seq 1 10); do echo "$F sim $k $k"; done
  for m in ridge lasso forest; do for s in kfold study; do echo "$P crc $m $s"; done; for k in $(seq 1 30); do echo "$P sim $m $k $k"; done; done; } | step
for m in $ALL; do for s in study kfold; do echo "pyenv/bin/python -I model_comparison/ref_sklearn.py \$OUT $s $m"; done; done | step
pyenv/bin/python -I model_comparison/ref_metrics.py "$OUT"; Rscript model_comparison/ref_metrics.R "$OUT"
pyenv/bin/python -I feature_stability/reference.py "$OUT"; pyenv/bin/python -I metadata_prediction/reference.py "$OUT"
pyenv/bin/python -I model_comparison/tables.py "$OUT"
