# Validation of feature stability

Generated 2027-01-01. Code: `app/src/lib/ml/stability.ts`. Run: `sh model_comparison/run_all.sh` from `validation/`. Worked examples by hand: `app/src/test/bugs_ml_engine.ts`.

## 1. Same numbers elsewhere

Selection frequency, median rank and quartiles, median weight, direction, share in the top 20, and the stability index of Nogueira, Sechidis and Brown (2018, JMLR 18:174, eq. 4) were calculated again with numpy and pandas from the weights of the single fits: 10,944 values, four models, three effect sizes, largest difference 9e-16. Nogueira's own program was not used; the index was written from the formula.

## 2. Simulated tables with a known answer

120 samples, 150 taxa, 10 of them differ between the groups; 10 fits (2 × 5 folds); mean of 10 tables (`sim.tsv`).

| Effect (natural log) | Model | AUROC | Index, top 20 | Index, taxa used | True taxa in the top 10 | Taxa used in ≥ 80% of fits | of them true |
|---|---|---|---|---|---|---|---|
| 0 (nothing to find) | LASSO | 0.50 | 0.20 | 0.15 | 0.1 of 6.6 | 4.4 | 0.2 |
| 0 | Ridge | 0.51 | 0.43 | | 0.3 of 10 | | |
| 0 | Forest | 0.53 | 0.41 | | 0.6 of 10 | | |
| 0 | Boosting | 0.53 | 0.26 | | 0.6 of 10 | | |
| 1 | LASSO | 0.81 | 0.52 | 0.42 | 7.4 of 10 | 11.9 | 7.2 |
| 1 | Ridge | 0.77 | 0.62 | | 8.0 of 10 | | |
| 1 | Forest | 0.89 | 0.59 | | 7.7 of 10 | | |
| 1 | Boosting | 0.87 | 0.51 | | 7.6 of 10 | | |
| 2 | LASSO | 0.99 | 0.72 | 0.70 | 8.8 of 9.4 | 8.3 | 8.0 |
| 2 | Ridge | 0.97 | 0.66 | | 9.4 of 10 | | |
| 2 | Forest | 1.00 | 0.64 | | 9.4 of 10 | | |
| 2 | Boosting | 0.99 | 0.62 | | 8.8 of 9.6 | | |

**What this means**

- **Stable is not the same as real.** With nothing to find, the index of the top 20 is still 0.20 to 0.43, and the LASSO uses 4.4 taxa in at least 80% of its fits. Two training sets of five folds share three quarters of their samples, so chance patterns return. Stability must be read together with the AUROC and with other studies.
- "Used" says something for the LASSO and the elastic net only. Ridge, forest and boosting were given about 131 of the 150 taxa in almost every fit, so their selection frequency only shows the abundance screen. The share of fits with a taxon in the top 20 works for all models.

## 3. The five colorectal cancer cohorts

One fit per left-out cohort, 232 species (`five_cohorts.tsv`). Index of the top 20: LASSO 0.53, ridge 0.64, forest 0.70, boosting 0.57. *Fusobacterium nucleatum*, *Peptostreptococcus stomatis*, *Porphyromonas asaccharolytica*, *Parvimonas* (unclassified), *Solobacterium moorei*, *Gemella morbillorum*, *Streptococcus salivarius* and *Clostridium symbiosum* are in the ten best of all four models. The models saw the same samples, so this is not independent evidence.

## Limits

Five fits give coarse shares (steps of 20%). No interval is given for the index, because the published one assumes independent samples.
