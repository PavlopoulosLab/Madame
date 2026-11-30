# Validation of the cross-study meta-analysis

Generated 2026-11-30.

1. Random-effects pooling vs `metafor::rma` (metafor 5.2.1), 200 random meta-analyses (k = 2-10, with and without heterogeneity): DerSimonian-Laird identical (max differences around 1e-14); REML identical to about 1e-9 when metafor runs to full precision (`control = list(threshold = 1e-12)`). With metafor's default stopping threshold (1e-5) its REML estimate differs from the converged value by up to 5e-5 in tau2. Reproduce: `node build/rma_check.mjs && Rscript meta/rma_ref.R`.
2. Whole pipeline on the 4 simulated IBD cohorts (per-study CLR effects with Welch SE, optional LinDA mean-shift bias correction, name harmonisation, REML pooling) vs an independent R recomputation + metafor:
   - clr: 57 taxa; max |diff| est 1.3e-11, se 2.1e-11, p 8.1e-12, tau2 3.0e-11
   - linda: 57 taxa; max |diff| est 4.1e-09, se 4.7e-09, p 1.1e-08, tau2 3.8e-08
   Harmonisation merged Escherichia-Shigella = Escherichia and Clostridium sensu stricto 1 = Clostridium across cohorts. Reproduce: `node build/pipeline_run.mjs && Rscript meta/pipeline_ref.R`.
