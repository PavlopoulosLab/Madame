# Every number of the evidence matrix, recomputed from the example files with base R (t.test, wilcox.test, p.adjust, lm),
# modeest (the LinDA correction) and metafor (REML). Nothing of the app is used except its results, which run.ts writes.
# Run from validation/: Rscript evidence/check.R
# comparison.tsv holds every value of the two examples as the page opens them, and of the other cases only what is not equal.
.libPaths(c(normalizePath("Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(jsonlite); library(metafor); library(modeest) })
source("examples.R") # example_path
build <- file.path(tempdir(), "evidence"); dir.create(build)
stopifnot(system2("../app/node_modules/.bin/esbuild", c("evidence/run.ts", "--bundle", "--platform=node", "--format=esm", "--log-level=warning", paste0("--outfile=", build, "/run.mjs"))) == 0)
stopifnot(system2("node", c(file.path(build, "run.mjs"), file.path(build, "madame.json"))) == 0)
madame <- fromJSON(file.path(build, "madame.json"), simplifyVector = FALSE)
CHANGE <- 0.2
none <- function(v) is.na(v) | grepl("^\\s*(na|n/a|nan|null|unknown|missing)?\\s*$", v, ignore.case = TRUE)
`%or%` <- function(a, b) if (is.null(a)) b else a

# ---------- the data ----------
read_example <- function(file) {
  j <- fromJSON(example_path(file), simplifyVector = FALSE)
  x <- t(sapply(j$counts, unlist)); colnames(x) <- unlist(j$samples)
  tax <- t(sapply(unlist(j$features), function(f) unlist(j$taxonomy[[f]])))
  md <- as.data.frame(t(sapply(unlist(j$samples), function(s) sapply(unlist(j$metaFields), function(f) j$metadata[[s]][[f]] %or% ""))), stringsAsFactors = FALSE)
  list(x = x, tax = tax, md = md)
}
# lineage down to the rank; a gap repeats the last known name
paths <- function(tax, rank) apply(tax[, seq_len(rank)], 1, function(l) { last <- NA; for (i in seq_along(l)) if (nzchar(l[i])) last <- l[i] else l[i] <- if (is.na(last)) "Unassigned" else paste("unclassified", last); paste(l, collapse = "|") })
# proportions of the taxa that pass the filters, closed to 1 again, and their CLR with half the smallest proportion added
prepare <- function(x, path, prevalence, detection) {
  g <- rowsum(x, path, reorder = FALSE); g <- g[, colSums(x) > 0, drop = FALSE]
  p <- sweep(g, 2, colSums(g), "/")
  g <- g[rowMeans(p > detection) >= prevalence & rowSums(g) > 0, , drop = FALSE]
  rel <- sweep(g, 2, colSums(g), "/"); half <- min(rel[rel > 0]) / 2
  list(rel = rel, half = half, clr = sweep(log2(rel + half), 2, colMeans(log2(rel + half))))
}
bh <- function(p) p.adjust(p, "BH", n = length(p))

# ---------- the comparison: both methods must agree ----------
compare <- function(d, a, b, alpha) {
  r <- t(sapply(rownames(d$clr), function(i) {
    u <- d$clr[i, a]; v <- d$clr[i, b]; w <- wilcox.test(d$rel[i, a], d$rel[i, b], exact = FALSE, correct = TRUE)
    c(t = mean(v) - mean(u), t.p = t.test(u, v)$p.value, w = log2((mean(d$rel[i, b]) + d$half) / (mean(d$rel[i, a]) + d$half)), w.p = w$p.value,
      w.way = if (is.na(w$p.value) || w$p.value >= 1) 0 else -sign(w$statistic[[1]] - length(u) * length(v) / 2), meanA = mean(d$rel[i, a]), meanB = mean(d$rel[i, b]))
  }))
  r <- as.data.frame(r); r$t.q <- bh(r$t.p); r$w.q <- bh(r$w.p); r$effect <- (r$t + r$w) / 2
  up <- (r$t.q < alpha & r$t > 0) + (r$w.q < alpha & r$w.way > 0); down <- (r$t.q < alpha & r$t < 0) + (r$w.q < alpha & r$w.way < 0)
  r$up <- up; r$down <- down; r$call <- ifelse(up == 2 & r$effect > 0, "up", ifelse(down == 2 & r$effect < 0, "down", "ns"))
  r
}
state <- function(call, dir) if (is.na(call)) "gone" else if (call == dir) "kept" else if (call == "ns") "lost" else "turned"

# ---------- linear models with and without a covariate, on the samples that have a value ----------
is_number <- function(v) { v <- v[!none(v) & tolower(v) != "none"]; length(unique(v)) > 2 && !anyNA(suppressWarnings(as.numeric(v))) }
adjust <- function(d, md, groups, field, alpha) {
  v <- md[[field]]; ok <- !none(v); y <- t(d$clr[, ok]); g <- groups[ok]; z <- if (is_number(v)) as.numeric(v[ok]) else factor(v[ok])
  one <- function(f) { s <- summary(lm(f)); m <- t(sapply(s, function(x) x$coefficients["gB", c(1, 4)])); q <- bh(m[, 2])
    data.frame(effect = m[, 1], call = ifelse(q < alpha, ifelse(m[, 1] > 0, "up", "down"), "ns"), row.names = colnames(y)) }
  list(n = sum(ok), without = one(y ~ g), with = one(y ~ g + z))
}
# what can be offered: no model can separate a field from the groups when the design loses rank, or the numbers do not overlap
separable <- function(md, groups, field) {
  v <- md[[field]]; ok <- !none(v); g <- groups[ok]; z <- if (is_number(v)) as.numeric(v[ok]) else factor(v[ok])
  if (is.numeric(z)) { r <- tapply(z, g, range); if (r$A[2] < r$B[1] || r$B[2] < r$A[1]) return(FALSE) }
  m <- model.matrix(~ g + z); qr(m)$rank == ncol(m)
}

# ---------- the studies ----------
study_effects <- function(ex, path, main, A, B, use) {
  d <- prepare(ex$x[, use], path, 0, 0); g <- ex$md[colnames(d$clr), main]; a <- which(g == A); b <- which(g == B); n <- length(a) + length(b)
  e <- rowMeans(d$clr[, b]) - rowMeans(d$clr[, a]); se <- sqrt(apply(d$clr[, a], 1, var) / length(a) + apply(d$clr[, b], 1, var) / length(b))
  e <- e - mlv(sqrt(n) * e, method = "meanshift", kernel = "gaussian") / sqrt(n)
  list(e = e, se = se, prev = rowMeans(d$rel[, c(a, b)] > 0), nA = length(a), nB = length(b))
}
pool <- function(y, se, test) rma(yi = y, vi = se^2, method = "REML", test = test, control = list(threshold = 1e-12, maxiter = 1000))
pool_all <- function(eff, taxa, test) {
  out <- lapply(taxa, function(i) {
    has <- sapply(eff, function(s) i %in% names(s$e) && s$prev[[i]] >= 0.1 && s$se[[i]] > 0)
    if (sum(has) < 2) return(NULL)
    y <- sapply(eff[has], function(s) s$e[[i]]); se <- sapply(eff[has], function(s) s$se[[i]]); f <- pool(y, se, test)
    all <- rep(NA_real_, length(eff)); all[has] <- y; left <- rep(NA, length(eff))
    if (sum(has) > 2) left[has] <- sapply(seq_along(y), function(k) { l <- pool(y[-k], se[-k], test); sign(l$b[1]) * (l$pval < 0.05) })
    list(k = sum(has), effects = all, est = f$b[1], lo = f$ci.lb, hi = f$ci.ub, p = f$pval, I2 = f$I2, left = left)
  }); names(out) <- taxa
  out <- Filter(Negate(is.null), out); q <- bh(sapply(out, `[[`, "p")); for (i in seq_along(out)) out[[i]]$q <- q[i]
  out
}
# The app takes the normal tail from Abramowitz & Stegun 7.1.26 (error up to 1.5e-7). BH multiplies it by at most the number of taxa.
# Such a difference is reported by itself, not as equal and not as wrong.
verdict <- function(m, r, tail, tol) {
  if (is.na(m) || is.na(r)) return(if (is.na(m) && is.na(r)) "yes" else "no")
  if (!is.numeric(m) || !is.numeric(r)) return(if (identical(as.character(m), as.character(r))) "yes" else "no")
  if (abs(m - r) <= tol) "yes" else if (abs(m - r) <= tail) "normal tail" else "no"
}
word <- function(i) if (i < 25) "low" else if (i < 50) "moderate" else if (i < 75) "substantial" else "high"

# ---------- compare ----------
res <- list(); add <- function(case, taxon, column, what, m, r, tail = 0, tol = 1e-7) {
  m <- if (is.null(m)) NA else unlist(m); r <- if (is.null(r)) NA else unlist(r)
  res[[length(res) + 1]] <<- data.frame(case, taxon, column, what, madame = if (is.numeric(m)) sprintf("%.10g", m) else as.character(m), r = if (is.numeric(r)) sprintf("%.10g", r) else as.character(r),
    difference = if (is.numeric(m) && is.numeric(r)) abs(m - r) else NA_real_, same = verdict(m, r, tail, tol))
}
for (c in madame) {
  ex <- read_example(c$file); st <- c$st; A <- st$groupA; B <- st$groupB; main <- st$groupField; rank <- if (st$rank == "Species") 7 else 6; path <- paths(ex$tax, rank)
  fact <- function(what, m, r, column = "0 setting") add(c$name, "", column, what, m, r)
  # filters: one at a time away from the settings of the page
  settings <- unique(rbind(data.frame(p = st$minPrevalence, d = st$minRelAbundance), data.frame(p = c(0.05, 0.1, 0.2, 0.3), d = st$minRelAbundance), data.frame(p = st$minPrevalence, d = c(0, 1e-4, 1e-3))))
  d <- lapply(seq_len(nrow(settings)), function(i) prepare(ex$x, path, settings$p[i], settings$d[i])); d <- d[!duplicated(lapply(d, function(z) list(rownames(z$rel), colnames(z$rel))))]
  fits <- lapply(d, function(z) { g <- ex$md[colnames(z$rel), main]; compare(z, which(g == A), which(g == B), st$alpha) })
  own <- fits[[1]]; found <- rownames(own)[own$call != "ns"]
  fact("filter settings tested", length(c$filters), length(d)); for (i in seq_along(d)) { fact(sprintf("taxa tested, %s", c$filters[[i]]$label), c$filters[[i]]$taxa, nrow(d[[i]]$rel)); fact(sprintf("samples tested, %s", c$filters[[i]]$label), c$filters[[i]]$samples, ncol(d[[i]]$rel)) }
  # covariates
  md <- ex$md[colnames(d[[1]]$clr), ]; groups <- factor(ifelse(md[[main]] == A, "A", "B"))
  others <- setdiff(names(md), main); levels_of <- sapply(others, function(f) length(unique(md[[f]][!none(md[[f]])])))
  usable <- others[sapply(others, function(f) (is_number(md[[f]]) || levels_of[[f]] <= 10) && levels_of[[f]] > 1 && mean(!none(md[[f]])) >= 0.5)]; free <- usable[sapply(usable, separable, md = md, groups = groups)]
  names_of <- function(l, keep) paste(sort(unlist(lapply(l, function(o) if (keep(o)) o$field))), collapse = ", ")
  fact("fields offered", names_of(c$offered, function(o) !o$tied && o$why == ""), paste(sort(free), collapse = ", ")); fact("fields that cannot be separated", names_of(c$offered, function(o) o$tied) %or% "", paste(sort(setdiff(usable, free)), collapse = ", "))
  adj <- lapply(unlist(c$chosen), function(f) adjust(d[[1]], md, groups, f, st$alpha)); names(adj) <- unlist(c$chosen)
  for (i in seq_along(adj)) fact(sprintf("samples with %s", names(adj)[i]), c$covariates[[i]]$samples, adj[[i]]$n)
  # studies
  pooled <- list(); eff <- list()
  if (nzchar(c$studyField)) {
    s <- ex$md[[c$studyField]]; n <- table(s, factor(ex$md[[main]], c(A, B))); keep <- sort(rownames(n)[n[, 1] >= 3 & n[, 2] >= 3])
    eff <- lapply(keep, function(k) study_effects(ex, path, main, A, B, s == k)); fact("studies", paste(sapply(c$studies, `[[`, "name"), collapse = ", "), paste(keep, collapse = ", "))
    for (i in seq_along(eff)) { fact(sprintf("samples of %s", keep[i]), c$studies[[i]]$nA + c$studies[[i]]$nB, eff[[i]]$nA + eff[[i]]$nB) }
    taxa <- unique(unlist(lapply(eff, function(e) names(e$e)))); pooled <- pool_all(eff, taxa[!grepl("\\|(unclassified|Unassigned)[^|]*$", taxa)], c$test)
  }
  fact("taxa found", paste(sort(sapply(c$rows, `[[`, "path")), collapse = "; "), paste(sort(found), collapse = "; "))
  for (m in c$rows) {
    i <- m$path; if (!i %in% rownames(own)) next
    r <- own[i, ]; dir <- r$call; s <- if (dir == "up") 1 else -1; put <- function(column, what, x, y, ...) add(c$name, m$taxon, column, what, x, y, ...)
    for (k in c("clr_t", "wilcox")) { z <- if (k == "clr_t") "t" else "w"; put("1 methods", paste(k, "effect"), m$methods[[k]]$effect, r[[z]]); put("1 methods", paste(k, "p"), m$methods[[k]]$p, r[[paste0(z, ".p")]], if (z == "w") 1.5e-7 else 0); put("1 methods", paste(k, "FDR"), m$methods[[k]]$q, r[[paste0(z, ".q")]], if (z == "w") 1.5e-7 * nrow(own) else 0) }
    put("1 methods", "direction", m$dir, dir); put("1 methods", "median effect", m$effect, r$effect); put("1 methods", "votes for", m$votes$`for`, if (s > 0) r$up else r$down); put("1 methods", "votes against", m$votes$against, if (s > 0) r$down else r$up)
    put("2 direction", "methods the same way", m$sameSign, sum(c(sign(r$t), r$w.way) == s)); put("2 direction", "methods with a direction", m$signs, sum(c(sign(r$t), r$w.way) != 0))
    put("2 direction", "mean share A", m$meanA, r$meanA); put("2 direction", "mean share B", m$meanB, r$meanB); put("2 direction", "averages agree", m$averages, sign(r$meanB - r$meanA) == s)
    fs <- sapply(fits, function(f) state(f[i, "call"], dir)); for (k in seq_along(fs)) put("3 filters", c$filters[[k]]$label, m$filters[[k]], fs[k])
    put("3 filters", "found in", m$filtersKept[[1]], sum(fs == "kept")); put("3 filters", "of", m$filtersKept[[2]], length(fs))
    a <- lapply(adj, function(x) { u <- x$without[i, ]; v <- x$with[i, ]; list(before = u$call == dir, state = state(v$call, dir), without = u$effect, effect = v$effect, change = v$effect / u$effect - 1) })
    for (k in seq_along(a)) for (w in names(a[[k]])) put(if (w == "change") "5 confounders" else "4 covariates", paste0(names(a)[k], ": ", w), m$covariates[[k]][[w]], a[[k]][[w]])
    before <- sapply(a, `[[`, "before"); kept <- sapply(a, function(x) x$state == "kept"); lose <- before & !kept; big <- abs(sapply(a, `[[`, "change")) >= CHANGE
    put("4 covariates", "kept with", m$covariatesKept[[1]], sum(before & kept)); put("4 covariates", "of", m$covariatesKept[[2]], sum(before)); put("4 covariates", "lost with", paste(unlist(m$lostWith), collapse = ", "), paste(names(a)[lose], collapse = ", "))
    put("5 confounders", "fields named", paste(unlist(m$suspects), collapse = ", "), paste(names(a)[lose | big], collapse = ", "))
    if (length(eff)) {
      p <- pooled[[i]]; q <- m$pooled; put("6 studies", "assessed", !is.null(q), !is.null(p))
      if (!is.null(p) || !is.null(q)) {
        for (k in seq_along(eff)) put("6 studies", paste("effect in", c$studies[[k]]$name), q$effects[[k]], if (is.null(p)) NA else p$effects[k])
        put("6 studies", "same direction", q$same, if (is.null(p)) NA else sum(sign(p$effects) == s, na.rm = TRUE)); put("6 studies", "of", q$k, p$k)
        put("6 studies", "pooled effect", q$est, p$est); put("6 studies", "pooled low", q$ci[[1]], p$lo); put("6 studies", "pooled high", q$ci[[2]], p$hi); put("6 studies", "pooled FDR", q$q, p$q)
        for (k in seq_along(eff)) { l <- Filter(function(x) x$study == k - 1, q$leftOut); put("7 leave one out", paste("kept without", c$studies[[k]]$name), if (length(l)) l[[1]]$kept else NA, if (is.null(p) || is.na(p$left[k])) NA else p$left[k] == s) }
        put("7 leave one out", "kept in", m$leftOutKept[[1]], sum(p$left == s, na.rm = TRUE)); put("7 leave one out", "of", m$leftOutKept[[2]], sum(!is.na(p$left)))
        put("8 heterogeneity", "I2", q$I2, p$I2, tol = 1e-5); put("8 heterogeneity", "word", m$word, if (is.null(p)) NA else word(p$I2))
      }
    }
  }
}
out <- do.call(rbind, res); out$difference <- signif(out$difference, 2)
write.table(out[out$case %in% c("zeller", "five_cohorts") | out$same != "yes", ], "evidence/comparison.tsv", sep = "\t", quote = FALSE, row.names = FALSE, na = "")
cat("\n"); print(table(out$case, factor(out$same, c("yes", "normal tail", "no")), dnn = c("case", "equal")))
cat("\nLargest numerical differences\n"); num <- out[!is.na(out$difference) & out$difference > 0, ]; num$what <- sub(" in .*", "", sub("^[^:]*: ", "", num$what))
print(aggregate(difference ~ column + what, num, max), row.names = FALSE)
if (any(out$same == "no")) { cat("\nNot equal\n"); print(out[out$same == "no", ], row.names = FALSE); quit(status = 1) }
