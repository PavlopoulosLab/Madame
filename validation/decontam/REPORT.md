# Validation of contaminant identification against decontam

Generated 2026-11-30. Reproduce: `node build/decontam_run.mjs && Rscript decontam/decontam_ref.R`.

Reference: decontam 1.32.0 (Davis et al. 2018, Microbiome 6:226), `isContaminant(seqtab, conc, neg, method, batch, threshold = 0.1)` with mocks removed from the input, on the simulated low-biomass example (36 samples, 8 extraction blanks, 2 extraction batches, 9 spiked reagent-contaminant genera among 71).

| method | batch | max abs diff p.freq | max abs diff p.prev | max abs diff score | MADAME calls | decontam calls | identical calls | contaminants found (of 9) | false flags |
|---|---|---|---|---|---|---|---|---|---|
| prevalence | none | NA | 5.82756065625745e-13 | 5.82756065625745e-13 | 0 | 0 | TRUE | 0 | 0 |
| prevalence | batch | NA | 1.25877086532e-12 | 1.25877086532e-12 | 0 | 0 | TRUE | 0 | 0 |
| frequency | none | 8.0013773384735e-13 | NA | 8.0013773384735e-13 | 9 | 9 | TRUE | 9 | 0 |
| frequency | batch | 2.33735253374334e-12 | NA | 2.33735253374334e-12 | 9 | 9 | TRUE | 9 | 0 |
| combined | none | 8.0013773384735e-13 | 5.82756065625745e-13 | 5.02931030155196e-14 | 9 | 9 | TRUE | 9 | 0 |
| combined | batch | 2.33735253374334e-12 | 1.25877086532e-12 | 1.53232981858764e-12 | 9 | 9 | TRUE | 9 | 0 |

Prevalence alone flags none of the spiked contaminants here: reagent DNA is added to every extraction, so the contaminants are present in nearly every sample as well as in the blanks. The frequency method (and the combined score) finds all nine. This is the situation decontam's authors describe for using DNA concentrations.
