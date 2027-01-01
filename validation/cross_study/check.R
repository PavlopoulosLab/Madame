# The card "Shared and study-specific taxa" and the two comparisons of the pooled result, recomputed in R from the published table:
# counting in base R, t.test, wilcox.test, p.adjust, modeest (the LinDA correction) and metafor (REML, z and Hartung-Knapp).
# Nothing of the app is used except its results, which run.ts writes. Run from validation/: Rscript cross_study/check.R
.libPaths(c(normalizePath("Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(jsonlite); library(metafor); library(modeest) })
OUT <- "build/cross_study"; dir.create(OUT, recursive = TRUE, showWarnings = FALSE)
stopifnot(system2("../app/node_modules/.bin/esbuild", c("cross_study/run.ts", "--bundle", "--platform=node", "--format=esm", "--log-level=warning", paste0("--outfile=", OUT, "/run.mjs"))) == 0,
          system2("node", c(file.path(OUT, "run.mjs"), file.path(OUT, "app.json"))) == 0)
app <- fromJSON(file.path(OUT, "app.json"))
d <- fromJSON("../app/.cache/examples/crc_multistudy.json")

x <- d$counts; stopifnot(is.matrix(x))
study <- vapply(d$samples, function(s) d$metadata[[s]]$study, ""); ill <- vapply(d$samples, function(s) d$metadata[[s]]$study_condition, "") == "CRC"
lineage <- t(vapply(d$features, function(f) d$taxonomy[[f]][1:6], character(6)))
genus <- rowsum(x, apply(lineage, 1, paste, collapse = "|")); name <- sub(".*\\|", "", rownames(genus))
stopifnot(!anyDuplicated(name[name != ""])) # one row per named genus
taxon <- name[name != ""]; studies <- sort(unique(study)); named <- which(name != "")

bad <- character(0); same <- function(what, a, b) { ok <- isTRUE(all.equal(a, b, tolerance = 1e-7, check.attributes = FALSE)); cat(sprintf("%-58s %s\n", what, if (ok) "equal" else "NOT EQUAL")); if (!ok) bad <<- c(bad, what) }
same("named genera", sort(unique(app$counts$taxon)), sort(taxon)); same("unclassified groups", app$unnamed, sum(name == ""))

# ---- found in how many samples of each group and study ----
count <- function(s, who) rowSums(genus[named, study == s & who, drop = FALSE] > 0)
A <- sapply(studies, count, !ill); B <- sapply(studies, count, ill); nA <- sapply(studies, function(s) sum(study == s & !ill)); nB <- sapply(studies, function(s) sum(study == s & ill))
rownames(A) <- rownames(B) <- taxon
pos <- cbind(match(app$counts$taxon, taxon), match(app$counts$study, studies))
same("samples with the taxon, reference group", app$counts$a, A[pos]); same("samples with the taxon, compared group", app$counts$b, B[pos])
same("samples per group", c(app$studies$nA, app$studies$nB), c(nA, nB))
combinations <- function(M) { k <- apply(M + 0, 1, paste, collapse = ""); k <- k[k != strrep("0", ncol(M))]; lapply(split(names(k), k), sort) }
checkSets <- function(what, M, got) { mine <- combinations(M); theirs <- setNames(got$combinations$taxa, got$combinations$key)
  same(paste0(what, ": combinations and their taxa"), theirs[names(mine)], mine); same(paste0(what, ": number of combinations"), length(theirs), length(mine)); same(paste0(what, ": size of each study's set"), got$sizes, unname(colSums(M))); mine }
found <- A + B > 0; often <- sweep(A + B, 2, nA + nB, "/") >= 0.1
sets <- list(detected = checkSets("detected", found, app$detected), prevalent = checkSets("in at least 10% of samples", often, app$prevalent))

# ---- the comparison within each study: filter, CLR and Welch, Wilcoxon, both must agree ----
share <- function(m) sweep(m, 2, colSums(m), "/")
clr <- function(p) { l <- log(p + min(p[p > 0]) / 2); sweep(l, 2, colMeans(l)) }
result <- sapply(studies, function(s) {
  m <- genus[, study == s]; g <- ill[study == s]; keep <- rowMeans(m > 0) >= 0.1 & rowSums(m) > 0; p <- share(m[keep, ]); z <- clr(p)
  welch <- apply(z, 1, function(v) { t <- t.test(v[g], v[!g]); c(t$estimate[1] - t$estimate[2], t$p.value) })
  rank <- apply(p, 1, function(v) { w <- suppressWarnings(wilcox.test(v[g], v[!g], exact = FALSE)); c(w$statistic / (sum(g) * sum(!g)) - 0.5, if (is.nan(w$p.value)) 1 else w$p.value) })
  hit <- p.adjust(welch[2, ], "BH") < 0.05 & p.adjust(rank[2, ], "BH") < 0.05; way <- sign(welch[1, ]) * (sign(welch[1, ]) == sign(rank[1, ]))
  out <- rep("filtered", nrow(m)); out[keep] <- ifelse(!hit | way == 0, "ns", ifelse(way > 0, "up", "down")); out[named] })
rownames(result) <- taxon
same("result of the test within each study", app$counts$result, result[pos])
for (k in c("significant", "up", "down")) sets[[k]] <- checkSets(k, if (k == "significant") result == "up" | result == "down" else result == k, app[[k]])

# ---- pooled ----
effect <- lapply(studies, function(s) { p <- share(genus[, study == s]); p <- p[rowSums(p) > 0, ]; z <- clr(p); g <- ill[study == s]; n <- length(g)
  e <- (rowMeans(z[, g]) - rowMeans(z[, !g])) / log(2); se <- sqrt(apply(z[, g], 1, var) / sum(g) + apply(z[, !g], 1, var) / sum(!g)) / log(2)
  e <- e - mlv(sqrt(n) * e, method = "meanshift", kernel = "gaussian") / sqrt(n); use <- rowMeans(p > 0) >= 0.1; list(e = e[use], v = se[use]^2) })
pool <- function(test, keep = seq_along(studies)) { rows <- rownames(genus)[named]
  f <- t(vapply(rows, function(r) { y <- unlist(lapply(effect[keep], function(s) s$e[r])); v <- unlist(lapply(effect[keep], function(s) s$v[r])); ok <- !is.na(y); if (sum(ok) < 2) return(rep(NA_real_, 7))
    m <- rma(yi = y[ok], vi = v[ok], method = "REML", test = test, control = list(threshold = 1e-12, maxiter = 1000)); c(sum(ok), m$b[1], m$se, m$pval, NA, m$I2, m$tau2) }, numeric(7)))
  dimnames(f) <- list(taxon, c("k", "est", "se", "p", "q", "I2", "tau2")); f <- f[!is.na(f[, "k"]), ]; f[, "q"] <- p.adjust(f[, "p"], "BH"); f }
z <- pool("z"); hk <- pool("knha")
for (x in list(list("z", z), list("knha", hk))) { a <- app[[x[[1]]]]; m <- x[[2]]; same(paste0("pooled, ", x[[1]], ": taxa"), sort(a$taxon), sort(rownames(m)))
  for (v in c("k", "est", "se")) same(paste0("pooled, ", x[[1]], ": ", v), a[[v]], m[a$taxon, v])
  # the mode in the LinDA correction is found by iteration, which moves P by up to about 5e-8
  for (v in c("p", "q")) { off <- max(abs(a[[v]] - m[a$taxon, v])); cat(sprintf("   largest difference in %s: %.1e\n", v, off)); if (off > 2e-7) bad <- c(bad, v) } }
tally <- function(a, b) { q <- b[, "q"][match(rownames(a), rownames(b))]; s <- a[, "q"] < 0.05; c(both = sum(s & q < 0.05, na.rm = TRUE), lost = sum(s & q >= 0.05, na.rm = TRUE), gained = sum(!s & q < 0.05, na.rm = TRUE), neither = sum(!s & q >= 0.05, na.rm = TRUE), apart = sum(is.na(q))) }
same("z-test against Hartung-Knapp", unlist(app$changes$knha), tally(z, hk))
left <- t(sapply(seq_along(studies), function(k) tally(z, pool("z", -k)))); rownames(left) <- studies
same("all studies against leaving one out", as.matrix(app$changes$without[, colnames(left)]), left)

# ---- tables of counts per study; nothing about a single sample ----
write <- function(t, f) write.table(t, file.path("cross_study", f), sep = "\t", quote = FALSE, row.names = FALSE)
key <- function(k) paste(studies[strsplit(k, "")[[1]] == "1"], collapse = " & ")
write(do.call(rbind, lapply(names(sets), function(m) do.call(rbind, lapply(names(sets[[m]])[order(-lengths(sets[[m]]))], function(k) data.frame(member = m, studies = key(k), n_studies = sum(strsplit(k, "")[[1]] == "1"), n_genera = length(sets[[m]][[k]]), genera = paste(sets[[m]][[k]], collapse = ";")))))), "combinations.tsv")
write(data.frame(genus = rep(taxon, length(studies)), study = rep(studies, each = length(taxon)), controls_with = c(A), controls = rep(nA, each = length(taxon)), crc_with = c(B), crc = rep(nB, each = length(taxon)), prevalence = signif(c(sweep(A + B, 2, nA + nB, "/")), 4), test_within_study = c(result)), "prevalence.tsv")
write(data.frame(genus = rownames(z), studies = z[, "k"], log2fc = signif(z[, "est"], 6), I2 = signif(z[, "I2"], 4), p_z = signif(z[, "p"], 6), fdr_z = signif(z[, "q"], 6), p_hartung_knapp = signif(hk[rownames(z), "p"], 6), fdr_hartung_knapp = signif(hk[rownames(z), "q"], 6))[order(z[, "p"]), ], "pooled.tsv")
write(data.frame(left_out = studies, left), "leave_one_out.tsv")

cat("\n"); print(lengths(sets$prevalent)); print(lengths(sets$detected)); print(rbind(controls = paste0(A["Fusobacterium", ], "/", nA), CRC = paste0(B["Fusobacterium", ], "/", nB)))
print(colSums(result == "up" | result == "down")); print(colSums(result == "filtered")); cat("FDR < 0.05: z", sum(z[, "q"] < 0.05), " Hartung-Knapp", sum(hk[, "q"] < 0.05), " of", nrow(z), "  smallest FDR, Hartung-Knapp", signif(min(hk[, "q"]), 3), "\n"); print(left)
if (length(bad)) stop("not equal: ", paste(bad, collapse = ", ")); cat("Everything is equal.\n")
