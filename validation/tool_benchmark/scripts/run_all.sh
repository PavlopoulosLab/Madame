#!/bin/sh
# Every tool, both data sets, two fresh browsers. Needs BENCH_TMP and a local copy of MADAME (see REPORT.md).
cd "$(dirname "$0")" || exit 1
for run in run1 run2; do for set in smokers twins; do for tool in ${TOOLS:-madame bioincode mreport amplilearn metatree}; do
  rm -rf "$BENCH_TMP/raw/${tool}_${set}_${run}"
  node "run_$tool.mjs" "$set" "$run" > "$BENCH_TMP/${tool}_${set}_${run}.log" 2>&1 && echo "ok $tool $set $run" || echo "FAILED $tool $set $run"
done; done; done
