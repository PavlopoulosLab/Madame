#!/usr/bin/env bash
# Indicator species (IndVal.g) validation: indicspecies::multipatt vs MADAME lib/methods/indval.ts.
# Usage (from anywhere): bash validation/indval/run.sh [nperm]   (default 9999)
set -euo pipefail
cd "$(dirname "$0")/.."
export NPERM=${1:-9999}
Rscript indval/indval_ref.R
../app/node_modules/.bin/esbuild indval/indval_run.ts --bundle --platform=node --format=esm --log-level=warning --outfile=build/indval_run.mjs
node build/indval_run.mjs
Rscript indval/indval_compare.R
