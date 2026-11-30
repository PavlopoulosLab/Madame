# Reference fits for the design-formula methods: lm (CLR), glm binomial (prevalence), MicrobiomeStat::linda, ALDEx2::aldex.glm
.libPaths(c(normalizePath("Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(ALDEx2); library(MicrobiomeStat); library(jsonlite) })
set.seed(3)
# paired dataset: smokers, throat, left vs right side of the same subject
data(smokers, package = "MicrobiomeStat")
ind <- smokers$meta$AIRWAYSITE == "Throat"
otu <- smokers$otu[, ind]; meta <- smokers$meta[ind, ]
otu <- otu[rowMeans(otu > 0) >= 0.1 & rowSums(otu) > 0, ]
subj <- as.character(meta$HOST_SUBJECT_ID); paired <- names(which(table(subj) == 2)); keep <- subj %in% paired
otu <- otu[, keep]; meta <- meta[keep, ]
write.table(data.frame(feature = rownames(otu), otu, check.names = FALSE), "data/smokers_paired_counts.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
write.table(data.frame(sample = colnames(otu), side = as.character(meta$SIDEOFBODY), subject = as.character(meta$HOST_SUBJECT_ID)), "data/smokers_paired_meta.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
cat(sprintf("smokers paired: %d features x %d samples (%d subjects)\n", nrow(otu), ncol(otu), length(paired)))

cases <- list(
  A = list(counts = "data/ibd_sim_counts.tsv", meta = "data/ibd_sim_meta.tsv", f = ~ diagnosis + age + sex, coef = "diagnosisIBD", ref = list(diagnosis = "Control")),
  B = list(counts = "data/ibd_sim_counts.tsv", meta = "data/ibd_sim_meta.tsv", f = ~ age + sex, coef = "age", ref = list()),
  C = list(counts = "data/ibd_sim_counts.tsv", meta = "data/ibd_sim_meta.tsv", f = ~ subtype + age, coef = "subtypeCD", ref = list(subtype = "Control")),
  D = list(counts = "data/smokers_paired_counts.tsv", meta = "data/smokers_paired_meta.tsv", f = ~ side + subject, coef = "sideRight", ref = list(side = "Left"))
)
for (nm in names(cases)) {
  cs <- cases[[nm]]
  x <- as.matrix(read.delim(cs$counts, row.names = 1, check.names = FALSE))
  md <- read.delim(cs$meta, row.names = 1, check.names = FALSE, stringsAsFactors = FALSE)[colnames(x), , drop = FALSE]
  for (v in all.vars(cs$f)) {
    if (is.numeric(md[[v]])) md[[v]] <- as.numeric(scale(md[[v]]))
    else { md[[v]] <- factor(md[[v]]); if (!is.null(cs$ref[[v]])) md[[v]] <- relevel(md[[v]], cs$ref[[v]]) }
  }
  mm <- model.matrix(cs$f, md)
  out <- data.frame(feature = rownames(x))
  # 1. CLR linear model
  clr <- apply(log(x + 0.5), 2, function(v) v - mean(v))
  fits <- apply(clr, 1, function(y) summary(lm(y ~ mm - 1))$coefficients[paste0("mm", cs$coef), c(1, 4)])
  out$clr_lm_effect <- fits[1, ] / log(2); out$clr_lm_p <- fits[2, ]; out$clr_lm_q <- p.adjust(fits[2, ], "BH")
  # 2. prevalence logistic with centred log depth
  ld <- log(pmax(1, colSums(x))); ld <- ld - mean(ld)
  bcol <- grep("^subject", colnames(mm), invert = TRUE)
  mp <- cbind(mm[, bcol, drop = FALSE], ld = ld)
  pr <- t(apply(x, 1, function(v) {
    y <- as.integer(v > 0); if (sum(y) %in% c(0, length(y))) return(c(0, 1))
    s <- suppressWarnings(summary(glm(y ~ mp - 1, family = binomial))$coefficients)
    r <- s[paste0("mp", cs$coef), ]; c(r[1], r[4])
  }))
  out$prev_effect <- pr[, 1] / log(2); out$prev_p <- pr[, 2]; out$prev_q <- p.adjust(pr[, 2], "BH")
  # 3. LinDA with the same formula (fixed effects only)
  li <- linda(feature.dat = x, meta.dat = md, formula = paste(deparse(cs$f), collapse = ""), feature.dat.type = "count", prev.filter = 0, mean.abund.filter = 0, verbose = FALSE)
  lo <- li$output[[cs$coef]][out$feature, ]
  out$linda_effect <- lo$log2FoldChange; out$linda_p <- lo$pvalue; out$linda_q <- lo$padj
  # 4. ALDEx2 glm
  t0 <- Sys.time()
  cl <- aldex.clr(as.data.frame(x), mm, mc.samples = 128, denom = "all", verbose = FALSE)
  ag <- aldex.glm(cl, fdr.method = "BH")
  key <- paste0(cs$coef)
  out$aldex_glm_effect <- ag[out$feature, paste0(key, ":Est")]
  out$aldex_glm_p <- ag[out$feature, paste0(key, ":pval")]
  out$aldex_glm_q <- ag[out$feature, paste0(key, ":pval.padj")]
  write.table(out, sprintf("design/%s_reference.tsv", nm), sep = "\t", quote = FALSE, row.names = FALSE)
  cat(sprintf("%s: n=%d p=%d, aldex.glm %.1fs\n", nm, nrow(mm), ncol(mm), as.numeric(difftime(Sys.time(), t0, units = "secs"))))
}
