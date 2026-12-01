# Reference for MADAME's ANOSIM / MiRKAT (app/src/lib/stats/assoc.ts): vegan::anosim and MiRKAT::MiRKAT
# (method = "permutation", omnibus = "permutation") on the distance matrices written by `node assoc_run.mjs dist`.
# For each test it also writes the exact permutations R used (same seed, same sample() calls), so the app code can be
# run on identical permutations, plus a larger run with another seed for the Monte-Carlo comparison.
.libPaths(c("/Users/gpavlopoulos/Documents/GitHub/Madame/validation/Rlib", .libPaths()))
suppressPackageStartupMessages({ library(vegan); library(MiRKAT); library(jsonlite) })
rd <- function(f) as.matrix(read.delim(f, row.names = 1, check.names = FALSE))
KS <- c(braycurtis = "Bray–Curtis", jaccard = "Jaccard", aitchison = "Aitchison")
Ds <- lapply(names(KS), function(k) rd(sprintf("ibd_%s.tsv", k))); names(Ds) <- names(KS)
Ks <- lapply(Ds, D2K)
for (k in names(Ks)) write.table(Ks[[k]], sprintf("K_%s.tsv", k), sep = "\t", quote = FALSE, col.names = NA)
md <- read.delim("ibd_meta.tsv", stringsAsFactors = FALSE)
n <- nrow(md); stopifnot(all(md$sample == rownames(Ds[[1]])))
NPERM <- 999; NBIG <- 9999
writeperm <- function(P, f) write.table(cbind(seq_len(nrow(P)), P), f, sep = "\t", quote = FALSE, row.names = FALSE, col.names = c("perm", paste0("s", seq_len(ncol(P)))))

# MiRKAT's score statistic with its own null model (as MiRKAT_binary / MiRKAT_continuous)
Qref <- function(y, X, type) {
  X1 <- if (is.null(X)) matrix(1, length(y), 1) else model.matrix(~., as.data.frame(X))
  q <- qr(X1); X1 <- X1[, q$pivot, drop = FALSE][, 1:q$rank, drop = FALSE]
  if (type == "D") { mod <- glm(y ~ X1 - 1, family = "binomial"); res <- y - mod$fitted.values; s2 <- 1 }
  else { mod <- lm(y ~ X1 - 1); res <- resid(mod); s2 <- summary(mod)$s^2 }
  sapply(Ks, function(K) MiRKAT:::getQ(K, res, s2))
}
cases <- list(
  bin = list(y = as.numeric(md$diagnosis == "IBD"), X = md[, c("age", "sex", "country")], type = "D"),
  bin0 = list(y = as.numeric(md$antibiotics_6m == "yes"), X = NULL, type = "D"),
  cont = list(y = md$bmi, X = md[, c("age", "sex")], type = "C"),
  cont0 = list(y = md$age, X = NULL, type = "C"))
mk <- list()
for (id in names(cases)) {
  cs <- cases[[id]]
  set.seed(1); P <- t(sapply(1:NPERM, function(i) sample(n))); writeperm(P, sprintf("perm_%s.tsv", id))
  set.seed(1); r <- MiRKAT(cs$y, X = cs$X, Ks = Ks, out_type = cs$type, method = "permutation", omnibus = "permutation", nperm = NPERM, returnR2 = TRUE)
  set.seed(2); rb <- MiRKAT(cs$y, X = cs$X, Ks = Ks, out_type = cs$type, method = "permutation", omnibus = "permutation", nperm = NBIG)
  mk[[id]] <- list(Q = unname(Qref(cs$y, cs$X, cs$type)), p = unname(r$p_values), omnibus = r$omnibus_p, R2 = unname(r$R2), nperm = NPERM,
                   pbig = unname(rb$p_values), omnibig = rb$omnibus_p, nbig = NBIG)
  cat(sprintf("MiRKAT %s: p = %s; omnibus %.4f | %d perms: p = %s; omnibus %.4f\n", id, paste(signif(r$p_values, 4), collapse = ", "), r$omnibus_p, NBIG, paste(signif(rb$p_values, 4), collapse = ", "), rb$omnibus_p))
}

dmd <- read.delim("diet_meta.tsv", stringsAsFactors = FALSE)
an <- list(
  ibd3_bray = list(D = Ds$braycurtis, g = md$subtype),
  ibd2_jac = list(D = Ds$jaccard, g = md$diagnosis),
  ibd_country_ait = list(D = Ds$aitchison, g = md$country),
  diet_bray = list(D = rd("diet_braycurtis.tsv"), g = dmd$group),
  diet_jac = list(D = rd("diet_jaccard.tsv"), g = dmd$group))
ao <- list()
for (id in names(an)) {
  a <- an[[id]]; N <- nrow(a$D)
  set.seed(1); P <- t(sapply(1:NPERM, function(i) sample(N))); writeperm(P, sprintf("perm_anosim_%s.tsv", id))
  r <- anosim(as.dist(a$D), a$g, permutations = P)
  set.seed(2); rb <- anosim(as.dist(a$D), a$g, permutations = NBIG)
  bs <- boxplot(r$dis.rank ~ r$class.vec, plot = FALSE) # the boxes plot.anosim draws
  ao[[id]] <- list(R = r$statistic, p = r$signif, nperm = NPERM, pbig = rb$signif, nbig = NBIG,
                   box = list(names = bs$names, stats = t(bs$stats), nout = as.numeric(table(factor(bs$group, levels = seq_along(bs$names))))))
  cat(sprintf("ANOSIM %s: R = %.6f, p = %.4f (%d) / %.4f (%d)\n", id, r$statistic, r$signif, NPERM, rb$signif, NBIG))
}
writeLines(toJSON(list(mirkat = mk, anosim = ao), digits = NA, auto_unbox = TRUE), "reference.json")
cat(sprintf("vegan %s, MiRKAT %s\n", packageVersion("vegan"), packageVersion("MiRKAT")))
