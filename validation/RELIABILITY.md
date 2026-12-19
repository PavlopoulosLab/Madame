# MADAME scientific reliability review

## What the simulations show

In a strong single-feature perturbation, increasing the required support from two to three of four methods reduced the mean fraction of calls outside the imposed truth from 17.70% to 5.46%. Every rule detected the large signal in these simulations. In the perfectly confounded batch scenario even four votes gave calls in every run. Do not select a threshold after looking at a study. Agreement is an exploratory summary and carries no general FDR guarantee.

| Scenario | Runs with any call, ≥2 | ≥3 | All four | Mean FDP, ≥2 | ≥3 | All four |
|---|---:|---:|---:|---:|---:|---:|
| Equal-depth null | 36 | 18 | 0 | 3.60% | 1.80% | 0% |
| One large shift | 1,000 | 1,000 | 1,000 | 17.70% | 5.46% | 0% |
| Sparse null | 41 | 18 | 0 | 4.10% | 1.80% | 0% |
| Fourfold depth imbalance | 58 | 23 | 0 | 5.80% | 2.30% | 0% |
| Batch aligned with group | 1,000 | 1,000 | 1,000 | 100% | 100% | 100% |

Each row represents 1,000 independent simulated tables evaluated under three rules on the same data. Run `npm run benchmark:da` from `app/` after installing the locked dependencies. The script prints per-scenario JSON including total false calls. The comparison uses the original four browser methods, per-method threshold 0.05, directional support for the median effect and no additional prevalence filter. The default for four methods remains two for continuity with the archived comparisons.

### Design and interpretation

Each table has 20 features and two groups of 12 independent samples. Poisson means start at 20. The signal multiplies the first feature mean in group B by 4.5. Sparse tables set the last ten means to 0.4. The depth scenario multiplies all group B means by four. The batch scenario multiplies four group B means by 4.5 and specifies no biological effect. Since technical batch and group coincide completely, the numerical differences cannot be attributed to biology. Input seeds are 804–808, and the Monte Carlo method uses the same fixed seed as the app.

Truth here means a directly imposed biological change in the count generator. An increase can change other features' proportions through compositional closure. Those secondary changes count against this truth even when a test correctly detects a change in relative abundance. Mean FDP averages the number of calls outside this truth divided by all calls per run, taking zero for a run without calls. These values are specific to the generator and estimand. They do not measure clinical accuracy. The CI checks are deterministic regression limits and are intentionally separate from statistical claims.

### Analysis safeguards

- Relative two-group input uses CLR Welch and Wilcoxon. Both must support the same direction. Relative formula designs use only CLR regression without consensus. Reconstructed counts are excluded from differential testing and the counts export. For whole-number percentages, mark the upload as scaled or send `relativeInput: true` through the analysis API. Integer values alone cannot identify the original measurement units.
- Blocked count designs exclude the browser logistic prevalence model because it cannot retain the block. The active method list is computed for each analysis. Check the exported manifest when comparing votes across analyses.
- For elastic-net classification, model-specific abundance screening, transformation, scaling and penalty calculation are trained within each applicable fold. Feature weights for features omitted in a fold are zero. Workspace preprocessing still precedes validation. Avoid selecting features or filter settings from outcomes before validation. Treat repeated-fold metrics as internal estimates.
- Draft downloads are disabled after analysis settings change until refreshed. Save edits separately before refreshing. Settings history and branch summaries stay in memory.

### Remaining evidence needed

Repeat validation on independently generated overdispersed and zero-inflated tables, weak effects, correlated features, incomplete confounding and held-out cohorts. Run fresh package comparisons for the modified design paths. Test accessibility and task completion with researchers, including first-time users. These checks are outside the current simulation and automated browser suite.
