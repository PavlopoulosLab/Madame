# metafor reference for knha_run.ts: rma(test = "z" and "knha") and the prediction interval of predict().
.libPaths(c(normalizePath("Rlib"), .libPaths())); suppressPackageStartupMessages(library(metafor)); options(width = 160)
fit <- function(y, v, method, test) {
  run <- function(step) suppressWarnings(rma(yi = y, vi = v, method = method, test = test, control = list(maxiter = 1000, threshold = 1e-12, stepadj = step)))
  f <- tryCatch(run(1), error = function(e) { cat("no convergence with full steps, half steps used: k =", length(y), method, test, "\n"); run(0.5) })
  pr <- predict(f, predtype = "Riley") # t with k - 2 df for both tests
  data.frame(est = f$b[1], se = f$se, ci_lb = f$ci.lb, ci_ub = f$ci.ub, p = f$pval, tau2 = f$tau2, pi_lb = pr$pi.lb, pi_ub = pr$pi.ub, k = f$k)
}
cols <- c("est", "se", "ci_lb", "ci_ub", "p", "tau2", "pi_lb", "pi_ub")
gap <- function(ref, mad) { ref[ref$k < 3, c("pi_lb", "pi_ub")] <- NA; stopifnot(identical(unname(is.na(ref$pi_lb)), is.na(mad$pi_lb))); d <- abs(as.matrix(ref[, cols]) - as.matrix(mad[, cols])); d }
show <- function(d, by) { top <- function(x) if (all(is.na(x))) NA else signif(max(x, na.rm = TRUE), 2); print(aggregate(as.data.frame(d), by, top), row.names = FALSE) }

cat("metafor", as.character(packageVersion("metafor")), "\n\nRandom and edge cases, largest absolute difference\n")
m <- read.delim("meta/knha_random.tsv", stringsAsFactors = FALSE)
inp <- m[m$y != "", ]; Y <- setNames(strsplit(inp$y, ","), inp$case); V <- setNames(strsplit(inp$v, ","), inp$case)
ref <- do.call(rbind, lapply(seq_len(nrow(m)), function(i) fit(as.numeric(Y[[as.character(m$case[i])]]), as.numeric(V[[as.character(m$case[i])]]), m$method[i], m$test[i])))
d <- gap(ref, m); edge <- !grepl("random", m$set)
show(d[!edge, ], list(method = m$method[!edge], test = m$test[!edge], k = ref$k[!edge])); show(d[edge, ], list(set = m$set[edge], test = m$test[edge]))
cat("\nAll cases together\n"); show(d, list(method = m$method, test = m$test))
cat("\nFits with tau2 = 0:", sum(ref$tau2 == 0 & m$test == "knha"), "of", sum(m$test == "knha"), "\n")
h <- m$test == "knha"; cat("Hartung-Knapp SE below the usual SE:", sum(ref$se[h] < ref$se[!h]), "of", sum(h), "; 95% CI narrower:", sum((ref$ci_ub - ref$ci_lb)[h] < (ref$ci_ub - ref$ci_lb)[!h]), "\n")

cat("\nSimulated IBD cohorts (LinDA effects), metafor on the effects of pipeline_linda.tsv\n")
e <- read.delim("meta/pipeline_linda.tsv", check.names = FALSE, stringsAsFactors = FALSE); p <- read.delim("meta/knha_pipeline.tsv", stringsAsFactors = FALSE)
ref <- do.call(rbind, lapply(seq_len(nrow(p)), function(i) { r <- e[e$taxon == p$taxon[i], ]
  y <- as.numeric(unlist(r[paste0("C", 1:4, "_eff")])); s <- as.numeric(unlist(r[paste0("C", 1:4, "_se")])); ok <- !is.na(y); fit(y[ok], s[ok]^2, p$method[i], p$test[i]) }))
ref$q <- ave(ref$p, p$method, p$test, FUN = function(x) p.adjust(x, "BH")); cols <- c(cols, "q")
show(gap(ref, p), list(method = p$method, test = p$test))
cat("\nDefault interval of predict(), degrees of freedom:", "z =", predict(rma(1:4, rep(1, 4)))$pi.dist, "; knha = t with", predict(rma(1:4, rep(1, 4), test = "knha"))$pi.ddf, "(k = 4)\n")
