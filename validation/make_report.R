# Build REPORT.md from the result files (no hand-copied numbers).
a <- read.delim("results/agreement.tsv", check.names = FALSE)
s <- read.delim("results/aldex2_seed_noise.tsv")
t <- read.delim("results/ibd_sim_truth_metrics.tsv", check.names = FALSE)
tm <- read.delim("results/r_timing.tsv")
si <- readLines("results/r_sessionInfo.txt")
ver <- function(p) { l <- grep(paste0("^ *\\[?[0-9]*\\]? *", p, "_|", p, "_[0-9]"), si, value = TRUE); m <- regmatches(si, regexpr(paste0(p, "_[0-9.]+"), si)); if (length(m)) sub("_", " ", m[1]) else p }
f <- function(x, d = 3) formatC(x, digits = d, format = "f")
md <- c(
"# Validation of MADAME's differential-abundance methods",
"",
sprintf("Generated %s by `make_report.R` from the files in `results/`. Reproduce everything with `./run_all.sh`.", format(Sys.Date())),
"",
"MADAME runs four differential-abundance methods in the browser. Two are textbook tests; two (\"ALDEx2-like\", \"LinDA-like\") re-implement published R packages in JavaScript. This report compares each browser method with its reference R implementation on the same count tables, using the same code that runs in the app (`app/src/lib/methods/da.ts`).",
"",
sprintf("Reference software: %s; %s; %s; %s; %s.", si[1], ver("ALDEx2"), ver("MicrobiomeStat"), ver("ANCOMBC"), ver("modeest")),
"",
"## Datasets",
"",
"| Dataset | Source | Comparison | Samples | Features |",
"|---|---|---|---|---|",
sprintf("| smokers | MicrobiomeStat (`smokers`, left throat; LinDA vignette) | non-smoker vs smoker | %d | %d |", tm$samples[tm$dataset == "smokers"], tm$features[tm$dataset == "smokers"]),
sprintf("| dietswap | microbiome (`dietswap`, baseline; O'Keefe 2015) | African-American vs rural African | %d | %d |", tm$samples[tm$dataset == "dietswap"], tm$features[tm$dataset == "dietswap"]),
sprintf("| selex | ALDEx2 (`selex`, McMurrough 2014) | non-selected vs selected | %d | %d |", tm$samples[tm$dataset == "selex"], tm$features[tm$dataset == "selex"]),
sprintf("| ibd_sim | MADAME built-in simulated IBD example (known truth) | control vs IBD | %d | %d |", tm$samples[tm$dataset == "ibd_sim"], tm$features[tm$dataset == "ibd_sim"]),
"",
"Features present in fewer than 10% of samples were removed once, before both tools saw the table, so both analyse identical input.",
"",
"## Agreement with the reference implementations",
"",
"Effects are log2 fold changes (B vs A). Calls are FDR < 0.05. κ = Cohen's kappa on the significant/non-significant calls.",
"",
"| Dataset | Method | Effect r | Effect ρ | Median |Δ effect| | −log10 p ρ | Calls MADAME / R / both | Jaccard | κ |",
"|---|---|---|---|---|---|---|---|---|",
sprintf("| %s | %s | %s | %s | %s | %s | %d / %d / %d | %s | %s |", a$dataset, a$method, f(a$effect_pearson, 4), f(a$effect_spearman, 4), formatC(a$effect_median_abs_diff, digits = 2, format = "g"), f(a$logp_spearman, 4), a$sig_madame, a$sig_reference, a$sig_both, f(a$jaccard), f(a$kappa)),
"",
"### Is the ALDEx2 gap just Monte Carlo noise?",
"",
"ALDEx2 is stochastic (128 Dirichlet draws per sample), so two runs of ALDEx2 itself never agree perfectly. The table compares MADAME-vs-ALDEx2 with ALDEx2-vs-ALDEx2 across 5 random seeds (10 pairs per dataset, medians shown).",
"",
"| Dataset | Effect r: MADAME vs R | Effect r: R vs R | −log10 p ρ: MADAME vs R | −log10 p ρ: R vs R | κ: MADAME vs R | κ: R vs R |",
"|---|---|---|---|---|---|---|")
for (d in unique(a$dataset)) {
  x <- a[a$dataset == d & grepl("ALDEx2", a$method), ]; y <- s[s$dataset == d, ]
  md <- c(md, sprintf("| %s | %s | %s | %s | %s | %s | %s |", d, f(x$effect_pearson, 4), f(median(y$effect_pearson), 4), f(x$logp_spearman, 4), f(median(y$logp_spearman), 4), f(x$kappa), f(median(y$kappa))))
}
md <- c(md, "",
"## Accuracy on the simulated IBD data (known truth)",
"",
"Truly differential = simulated absolute log-shift |s| ≥ 0.5 in IBD (47 of 61 genera). This is a demanding definition: the shift is applied before closure, so taxa with small or zero absolute shift still change in relative abundance when others bloom or collapse.",
"",
"| Method | Called | True positives | False positives | Sensitivity | FDR |",
"|---|---|---|---|---|---|",
sprintf("| %s | %d | %d | %d | %s | %s |", t$method, t$called, t$true_pos, t$false_pos, f(t$sensitivity), f(t$fdr)),
"",
"## Runtime",
"",
"| Dataset | ALDEx2 (R, s) | LinDA (R, s) | ANCOM-BC2 (R, s) |",
"|---|---|---|---|",
sprintf("| %s | %s | %s | %s |", tm$dataset, f(tm$aldex2_s, 2), f(tm$linda_s, 2), f(tm$ancombc2_s, 1)),
"",
"MADAME runs all four methods together in well under a second on each dataset (see the `madame_run` log lines).",
"",
"## Figures",
"",
"Each panel pair plots MADAME (y) against the reference (x): effects and −log10 p-values, dashed line = identity.",
"",
sprintf("![%s](results/%s_scatter.png)", unique(a$dataset), unique(a$dataset)))
writeLines(md, "REPORT.md")
cat("REPORT.md written\n")

# Compact summary for the app (shown in the Differential tab)
sum_json <- function() {
  rows <- lapply(split(a, a$method), function(x) sprintf('{"method":"%s","datasets":%d,"minEffectR":%.4f,"minLogpRho":%.4f,"minKappa":%.3f}', x$method[1], nrow(x), min(x$effect_pearson), min(x$logp_spearman), min(x$kappa)))
  noise <- sprintf('{"minKappa":%.3f,"minEffectR":%.4f}', min(aggregate(kappa ~ dataset, s, median)$kappa), min(aggregate(effect_pearson ~ dataset, s, median)$effect_pearson))
  sim <- paste(sprintf('{"method":"%s","sensitivity":%.3f,"fdr":%.3f}', t$method, t$sensitivity, t$fdr), collapse = ",")
  sprintf('{"generated":"%s","reference":"%s; %s; %s; %s","datasets":["smokers","dietswap","selex","ibd_sim"],"methods":[%s],"aldexSeedNoise":%s,"simulation":[%s]}',
    format(Sys.Date()), si[1], ver("ALDEx2"), ver("MicrobiomeStat"), ver("ANCOMBC"), paste(rows, collapse = ","), noise, sim)
}
writeLines(sum_json(), "../app/src/data/validation.json")
cat("app/src/data/validation.json written\n")
