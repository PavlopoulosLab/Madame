# Validation

Each folder compares one part of MADAME with reference software and holds the scripts, the results and a report. Start with `REPORT.md`.

The repository holds our scripts and results, the diet swap study (public domain, CC0) and simulated data. It does **not** hold the tables of other people, or tables made from them sample by sample. Git ignores these files (`.gitignore`), and the commands below make them again.

## What the automatic tests need

From `app/`:

```
node scripts/validation_inputs.mjs   # needs the internet the first time
npm run validate
npm run test:reference
```

The script reads the files of five R packages from GitHub, each at a fixed commit, checks their SHA-256 and writes only what is missing:

| Written | From | Commit |
|---|---|---|
| `data/smokers_counts.tsv`, `data/smokers_groups.tsv` | MicrobiomeStat (`cran/MicrobiomeStat`), left throat, OTUs in at least 10% of the samples | in `app/src/lib/io/publicExamples.ts` |
| `data/selex_counts.tsv`, `data/selex_groups.tsv` | ALDEx2 (`ggloor/ALDEx_bioc`), features in at least 10% of the samples | `0cffe71` |
| `phylo/gp_otu.tsv`, `phylo/gp_tree.nwk`, `phylo/gp_bacteroidetes_ids.txt` | phyloseq (`joey711/phyloseq`), GlobalPatterns | in `app/src/lib/io/publicExamples.ts` |
| `network/amgut_counts.tsv` | SpiecEasi (`zdk123/SpiecEasi`), `amgut1.filt`: counts only | `03b96da` |
| `integration/gene.tsv`, `integration/lipid.tsv` | mixOmics (`mixOmicsTeam/mixOmics`), nutrimouse | `54ada5c` |

## The published studies

Scripts that use a published study of MADAME ask for it by name: `example()` in `app/src/test/examples.ts`, `example_path()` in `examples.R` and `examples.py`. On first use, `app/scripts/fetch_examples.mjs` reads the studies from their sources with the code of the app and keeps them in `app/.cache/examples`.

American Gut is no longer a study of MADAME, but the benchmarks of the decision rule (`consensus_benchmark`, `proportions_benchmark`) were made with it. To run them again, run `Rscript validation/retired_examples.R` first, from the folder of the repository. It makes the same table from the installed R package SpiecEasi.

## Other inputs that are not in the repository

Run the commands from `validation/` unless the table says otherwise. The R packages come from `install.R`.

| Files | Made by |
|---|---|
| `data/smokers_paired_counts.tsv`, `data/smokers_paired_meta.tsv` | `Rscript design/reference_design.R` |
| `batch/reference.json` | in `batch/`: `Rscript reference.R` |
| `batch/reference_ties.json` | in `batch/`: `Rscript ties_check.R` |
| `ordination/twins_counts.tsv`, `ordination/dune_*.tsv`, `ordination/feast_counts.tsv` | in `ordination/`: `Rscript reference.R` |
| `ordination/gemelli_ref.json` | in `ordination/`, after that: `python gemelli_ref.py` with the Python package gemelli |
| `neutral_model/in_*.tsv` | `neutral_model/neutral_run.ts`, see its report |
| `logratio_balances/smokers_x.tsv`, `smokers_y.tsv` | `node build/bal_run.mjs inputs`, see its report |
| `tool_benchmark/inputs/` | `python3 tool_benchmark/scripts/prepare_inputs.py` |
| `microbiomeanalyst/inputs/`, `microbiomeanalyst/results/inputs_removed_samples.tsv` | `python3 microbiomeanalyst/scripts/prepare_inputs.py` |
| `microbiomeanalyst/results/microbiomeanalyst/*_shannon.csv`, `clr_first3_U1.csv` | downloaded by hand from MicrobiomeAnalyst, see `microbiomeanalyst/PROTOCOL.md`; they repeat age, sex and smoking of each sample |

In `permdisp/reference.json` the samples of the smokers are numbered, because their names are not part of this repository. The distances and the order are those of R.
