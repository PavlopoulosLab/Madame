#!/usr/bin/env bash
# Reproduce the MADAME differential-abundance validation end to end.
# Needs: R >= 4.4 (+ cmake, gsl for building ANCOMBC/MicrobiomeStat), Node >= 20, and app/node_modules (cd ../app && npm install).
set -euo pipefail
cd "$(dirname "$0")"
[ -d Rlib/ALDEx2 ] || Rscript install.R
ESB=../app/node_modules/.bin/esbuild
$ESB export_example.ts --bundle --platform=node --format=esm --log-level=warning --outfile=build/export_example.mjs
$ESB madame_run.ts --bundle --platform=node --format=esm --log-level=warning --outfile=build/madame_run.mjs
node build/export_example.mjs
Rscript reference.R
for d in smokers:nonsmoker:smoker dietswap:AAM:AFR selex:NS:S ibd_sim:Control:IBD; do
  IFS=: read -r n a b <<< "$d"
  node build/madame_run.mjs "data/${n}_counts.tsv" "data/${n}_groups.tsv" "$a" "$b" "results/${n}_madame.tsv"
done
Rscript compare.R
Rscript aldex_seed_noise.R
Rscript make_report.R
echo "Done: see REPORT.md"
