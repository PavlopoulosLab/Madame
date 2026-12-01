# Reference: indicspecies::multipatt(func = "IndVal.g") on real data. Run from validation/: Rscript indval/indval_ref.R
# Writes, per configuration, indval/<cfg>_input.tsv (relative abundances, taxa × samples), <cfg>_groups.tsv and
# <cfg>_ref.tsv (every taxon × combination: A, B, stat; plus the best combination and its permutation p).
.libPaths(c("/Users/gpavlopoulos/Documents/GitHub/Madame/validation/Rlib", .libPaths()))
suppressPackageStartupMessages({ library(indicspecies); library(microbiome) })
NPERM <- as.integer(Sys.getenv("NPERM", "9999"))
rel_of <- function(x) sweep(x, 2, colSums(x), "/")
read_counts <- function(f) as.matrix(read.delim(f, row.names = 1, check.names = FALSE))

sets <- list()
# dietswap (Lahti), first time point, nationality (2 groups): the MADAME validation table
x <- read_counts("data/dietswap_counts.tsv"); g <- read.delim("data/dietswap_groups.tsv", stringsAsFactors = FALSE)
sets$dietswap_nat <- list(x = x[, g$sample], g = g$group)
# dietswap, all 222 samples, BMI group (lean / overweight / obese), from microbiome::dietswap
data(dietswap); x <- abundances(dietswap); m <- meta(dietswap)
sets$dietswap_bmi <- list(x = x, g = as.character(m[colnames(x), "bmi_group"]))
# simulated IBD: diagnosis (2 groups) and subtype (Control / CD / UC)
x <- read_counts("data/ibd_sim_counts.tsv"); md <- read.delim("data/ibd_sim_meta.tsv", stringsAsFactors = FALSE, row.names = 1)
sets$ibd_diag <- list(x = x, g = md[colnames(x), "diagnosis"])
sets$ibd_subtype <- list(x = x, g = md[colnames(x), "subtype"])

# single groups (duleg = TRUE), all combinations (duleg = FALSE, multipatt default max.order = k), and combinations
# without the all-groups set (max.order = k - 1)
cfgs <- list(c("dietswap_nat", "single"), c("dietswap_bmi", "single"), c("dietswap_bmi", "comb"), c("dietswap_bmi", "combk1"),
             c("ibd_diag", "single"), c("ibd_subtype", "single"), c("ibd_subtype", "comb"), c("ibd_subtype", "combk1"))
for (cf in cfgs) {
  s <- sets[[cf[1]]]; duleg <- cf[2] == "single"; tag <- paste(cf[1], cf[2], sep = "_")
  k <- length(unique(s$g)); mo <- if (cf[2] == "combk1") k - 1 else NULL
  rel <- rel_of(s$x); rel <- rel[rowSums(rel) > 0, , drop = FALSE]
  write.table(data.frame(taxon = rownames(rel), rel, check.names = FALSE), sprintf("indval/%s_input.tsv", cf[1]), sep = "\t", quote = FALSE, row.names = FALSE)
  write.table(data.frame(sample = colnames(rel), group = s$g), sprintf("indval/%s_groups.tsv", cf[1]), sep = "\t", quote = FALSE, row.names = FALSE)
  set.seed(1)
  t0 <- Sys.time()
  mp <- multipatt(t(rel), s$g, func = "IndVal.g", duleg = duleg, max.order = mo, control = how(nperm = NPERM))
  el <- as.numeric(difftime(Sys.time(), t0, units = "secs"))
  combos <- colnames(mp$str)
  long <- do.call(rbind, lapply(seq_along(combos), function(c) data.frame(taxon = rownames(rel), combo = combos[c], A = mp$A[, c], B = mp$B[, c], stat = mp$str[, c])))
  best <- data.frame(taxon = rownames(rel), best = combos[mp$sign$index], stat_best = mp$sign$stat, p = mp$sign$p.value)
  out <- merge(long, best, by = "taxon")
  write.table(out, sprintf("indval/%s_ref.tsv", tag), sep = "\t", quote = FALSE, row.names = FALSE)
  writeLines(levels(as.factor(s$g)), sprintf("indval/%s_levels.txt", cf[1]))
  cat(sprintf("%s: %d taxa x %d samples, %d groups, %d combinations, %d permutations in %.1f s\n", tag, nrow(rel), ncol(rel), length(unique(s$g)), length(combos), NPERM, el))
}
