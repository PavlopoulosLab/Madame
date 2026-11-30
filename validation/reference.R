# Reference implementations for validating MADAME's browser DA methods.
# Writes data/<name>_counts.tsv + _groups.tsv (shared input) and results/<name>_reference.tsv.
.libPaths(c(normalizePath("Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(ALDEx2); library(MicrobiomeStat); library(phyloseq); library(microbiome) })
set.seed(11)
dir.create("data", showWarnings = FALSE); dir.create("results", showWarnings = FALSE)

prev_filter <- function(x, prev = 0.1) x[rowMeans(x > 0) >= prev & rowSums(x) > 0, , drop = FALSE]

write_input <- function(name, counts, groups) {
  counts <- as.matrix(counts); storage.mode(counts) <- "double"
  df <- data.frame(feature = rownames(counts), counts, check.names = FALSE)
  write.table(df, sprintf("data/%s_counts.tsv", name), sep = "\t", quote = FALSE, row.names = FALSE)
  write.table(data.frame(sample = colnames(counts), group = groups), sprintf("data/%s_groups.tsv", name), sep = "\t", quote = FALSE, row.names = FALSE)
}

datasets <- list()

# 1. smokers (MicrobiomeStat; LinDA vignette): left throat, smoker vs non-smoker
data(smokers, package = "MicrobiomeStat")
ind <- smokers$meta$AIRWAYSITE == "Throat" & smokers$meta$SIDEOFBODY == "Left"
datasets$smokers <- list(counts = prev_filter(smokers$otu[, ind]), groups = ifelse(smokers$meta$SMOKER[ind] == "y", "smoker", "nonsmoker"), A = "nonsmoker", B = "smoker")

# 2. dietswap (microbiome): baseline samples, African-American (AAM) vs rural African (AFR)
data(dietswap, package = "microbiome")
ds <- subset_samples(dietswap, timepoint == 1)
datasets$dietswap <- list(counts = prev_filter(as(otu_table(ds), "matrix")), groups = as.character(sample_data(ds)$nationality), A = "AAM", B = "AFR")

# 3. selex (ALDEx2): selected (S) vs non-selected (NS), 7 vs 7
data(selex, package = "ALDEx2")
datasets$selex <- list(counts = prev_filter(as.matrix(selex)), groups = c(rep("NS", 7), rep("S", 7)), A = "NS", B = "S")

# 4. MADAME simulated IBD example (exported by export_example.ts; has ground truth)
sim <- as.matrix(read.delim("data/ibd_sim_counts.tsv", row.names = 1, check.names = FALSE))
simg <- read.delim("data/ibd_sim_groups.tsv")
datasets$ibd_sim <- list(counts = sim, groups = simg$group[match(colnames(sim), simg$sample)], A = "Control", B = "IBD")

timing <- data.frame()
for (name in names(datasets)) {
  d <- datasets[[name]]
  x <- d$counts; g <- factor(d$groups, levels = c(d$A, d$B))
  if (name != "ibd_sim") write_input(name, x, as.character(g))
  cat(sprintf("%s: %d features x %d samples (%d %s / %d %s)\n", name, nrow(x), ncol(x), sum(g == d$A), d$A, sum(g == d$B), d$B))
  out <- data.frame(feature = rownames(x))

  # CLR + Welch t (natural log, pseudocount 0.5), effect in log2 units
  clr <- apply(log(x + 0.5), 2, function(v) v - mean(v))
  tp <- apply(clr, 1, function(v) t.test(v[g == d$B], v[g == d$A])$p.value)
  out$clr_t_p <- tp; out$clr_t_q <- p.adjust(tp, "BH")
  out$clr_t_effect <- (rowMeans(clr[, g == d$B, drop = FALSE]) - rowMeans(clr[, g == d$A, drop = FALSE])) / log(2)

  # Wilcoxon rank-sum on proportions (normal approximation with continuity correction, as in MADAME)
  rel <- sweep(x, 2, colSums(x), "/")
  out$wilcox_p <- apply(rel, 1, function(v) suppressWarnings(wilcox.test(v[g == d$A], v[g == d$B], exact = FALSE, correct = TRUE)$p.value))
  out$wilcox_p[is.na(out$wilcox_p)] <- 1
  out$wilcox_q <- p.adjust(out$wilcox_p, "BH")
  mnz <- min(rel[rel > 0])
  out$wilcox_effect <- log2((rowMeans(rel[, g == d$B, drop = FALSE]) + mnz / 2) / (rowMeans(rel[, g == d$A, drop = FALSE]) + mnz / 2))

  # ALDEx2 (128 Monte-Carlo Dirichlet instances, Welch t, effect sizes)
  t0 <- Sys.time()
  al <- aldex(as.data.frame(x), as.character(g), mc.samples = 128, test = "t", effect = TRUE, denom = "all", verbose = FALSE)
  ta <- as.numeric(difftime(Sys.time(), t0, units = "secs"))
  al <- al[match(out$feature, rownames(al)), ]
  out$aldex_effect <- al$diff.btw; out$aldex_effectsize <- al$effect; out$aldex_p <- al$we.ep; out$aldex_q <- al$we.eBH

  # LinDA (MicrobiomeStat defaults: pseudocount 0.5, winsorisation, mode bias correction)
  t0 <- Sys.time()
  meta <- data.frame(group = g, row.names = colnames(x))
  li <- linda(feature.dat = x, meta.dat = meta, formula = "~group", feature.dat.type = "count", prev.filter = 0, mean.abund.filter = 0, alpha = 0.05, verbose = FALSE)
  tl <- as.numeric(difftime(Sys.time(), t0, units = "secs"))
  lo <- li$output[[1]]; lo <- lo[match(out$feature, rownames(lo)), ]
  out$linda_effect <- lo$log2FoldChange; out$linda_p <- lo$pvalue; out$linda_q <- lo$padj

  # ANCOM-BC2 as an extra, independent reference (not mirrored in MADAME)
  ta2 <- NA
  ab <- tryCatch({
    suppressPackageStartupMessages(library(ANCOMBC))
    t0 <- Sys.time()
    ps <- phyloseq(otu_table(x, taxa_are_rows = TRUE), sample_data(meta))
    r <- ancombc2(data = ps, fix_formula = "group", p_adj_method = "BH", prv_cut = 0, lib_cut = 0, alpha = 0.05, verbose = FALSE)$res
    ta2 <- as.numeric(difftime(Sys.time(), t0, units = "secs"))
    r
  }, error = function(e) { message("ANCOM-BC2 failed on ", name, ": ", conditionMessage(e)); NULL })
  if (!is.null(ab)) {
    lfc <- grep("^lfc_group", names(ab), value = TRUE); qq <- grep("^q_group", names(ab), value = TRUE); pp <- grep("^p_group", names(ab), value = TRUE)
    ab <- ab[match(out$feature, ab$taxon), ]
    out$ancombc2_effect <- ab[[lfc]] / log(2); out$ancombc2_p <- ab[[pp]]; out$ancombc2_q <- ab[[qq]]
  }
  write.table(out, sprintf("results/%s_reference.tsv", name), sep = "\t", quote = FALSE, row.names = FALSE)
  timing <- rbind(timing, data.frame(dataset = name, features = nrow(x), samples = ncol(x), aldex2_s = ta, linda_s = tl, ancombc2_s = ta2))
}
write.table(timing, "results/r_timing.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
writeLines(capture.output(sessionInfo()), "results/r_sessionInfo.txt")
print(timing)
