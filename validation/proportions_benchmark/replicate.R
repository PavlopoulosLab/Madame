# Rscript replicate.R OUT   a second implementation of the whole study in R: generator, changes of real tables, permutations, tests, rule and
# scores, with R's own random numbers. It shares only the fitted parameters (OUT/genus.json, ...) and the list of conditions (OUT/scenarios.json).
# Writes replicate.tsv: every percentage of results.tsv and permutations.tsv beside its value here, with z = difference / standard error.
Sys.setenv(OPENBLAS_NUM_THREADS = 1, OMP_NUM_THREADS = 1, VECLIB_MAXIMUM_THREADS = 1)
.libPaths(c(normalizePath("../Rlib"), .libPaths())); library(jsonlite); library(parallel)
out <- commandArgs(TRUE)[1]; CORES <- 4; PERMUTATIONS <- 4000
source("../examples.R") # example_path
templates <- lapply(c(genus = "genus", species = "species", smokers = "smokers", americangut = "americangut"), function(n) fromJSON(file.path(out, paste0(n, ".json"))))
conditions <- fromJSON(file.path(out, "scenarios.json"))
close1 <- function(x) sweep(x, 2, colSums(x), "/")
sig <- function(p, way) { way[!(p.adjust(p, "BH") < 0.05)] <- 0; way[is.na(way)] <- 0; way }

# ---- tests on a closed table x, g = 0 or 1
clr <- function(x) { l <- log2(x + min(x[x > 0]) / 2); sweep(l, 2, colMeans(l)) }
two_methods <- function(x, g) {
  y <- clr(x); a <- g == 0; b <- g == 1; nA <- sum(a); nB <- sum(b); N <- nA + nB
  v <- function(m) rowSums((m - rowMeans(m))^2) / (ncol(m) - 1) / ncol(m)
  vA <- v(y[, a]); vB <- v(y[, b]); t <- (rowMeans(y[, b]) - rowMeans(y[, a])) / sqrt(vA + vB)
  p1 <- 2 * pt(-abs(t), (vA + vB)^2 / (vA^2 / (nA - 1) + vB^2 / (nB - 1)))
  r <- t(apply(signif(x, 12), 1, rank)); d <- rowSums(r[, b]) - nB * (nB + 1) / 2 - nA * nB / 2
  ties <- apply(r, 1, function(z) { k <- tabulate(round(2 * z)); sum(k^3 - k) })
  s <- sqrt(nA * nB / 12 * (N + 1 - ties / (N * (N - 1)))); p2 <- ifelse(s == 0, 1, 2 * pnorm(-pmax(0, abs(d) - 0.5) / s))
  w1 <- sig(p1, sign(t)); w2 <- sig(p2, sign(d)); cbind(clr_t = w1, wilcox = w2, consensus = ifelse(w1 == w2, w1, 0))
}
adjusted <- function(x, g, batch) {
  y <- clr(x); X <- cbind(1, g, batch); q <- solve(crossprod(X)); B <- y %*% X %*% q; df <- nrow(X) - 3
  t <- B[, 2] / sqrt(rowSums((y - B %*% t(X))^2) / df * q[2, 2]); cbind(clr_lm = sig(2 * pt(-abs(t), df), sign(t)))
}
score <- function(w, lfc, shift) {
  n <- colSums(w != 0); true <- colSums(w * lfc > 0)
  rbind(any_call = n > 0, fdr = (n - true) / pmax(1, n), sensitivity = if (any(lfc != 0)) true / sum(lfc != 0) else NA, fdr_relative = colSums(w != 0 & w * (lfc - shift) < 0.1) / pmax(1, n))
}
analyse <- function(v, g, lfc, shift, prevalence, batch = NULL) {
  ok <- colSums(v) > 0; v <- v[, ok]; g <- g[ok]; batch <- batch[ok]; k <- rowMeans(v > 0) >= prevalence & rowSums(v) > 0
  x <- v[k, ]; ok <- colSums(x) > 0; x <- close1(x[, ok])
  score(if (is.null(batch)) two_methods(x, g[ok]) else adjusted(x, g[ok], batch[ok]), lfc[k], shift)
}
summarise <- function(id, runs) { # list of measure x rule matrices
  a <- simplify2array(runs); do.call(rbind, lapply(dimnames(a)[[2]], function(rule) do.call(rbind, lapply(dimnames(a)[[1]], function(m) {
    v <- a[m, rule, ]; v <- v[!is.na(v)]; if (length(v)) data.frame(condition = id, rule = rule, measure = m, runs = length(v), value = mean(v), se = sd(v) / sqrt(length(v))) }))))
}

# ---- simulated tables
with_zeros <- function(t, power) { # share of zeros of every taxon to this power
  if (is.null(power) || power == 1) return(t$logq)
  U <- pnorm(t$zmin + (seq_len(ncol(t$logq)) - 1) * t$zstep)
  t(sapply(seq_len(nrow(t$logq)), function(i) {
    q <- t$logq[i, ]; zero <- mean(t$rel[i, ] == 0); now <- zero^power
    from <- ifelse(U <= now, zero * U / max(now, 1e-300), zero + (1 - zero) * (U - now) / (1 - now))
    k <- pmin(findInterval(from, U, left.open = TRUE) + 1, length(U)); j <- pmax(k - 1, 1)
    ifelse(k == 1 | q[j] < -900, q[k], q[j] + (q[k] - q[j]) * (from - U[j]) / (U[k] - U[j]))
  }))
}
abundance <- function(t, logq, n) {
  p <- nrow(logq); x <- (t$L %*% matrix(rnorm(p * n), p) - t$zmin) / t$zstep; x <- pmin(pmax(x, 0), ncol(logq) - 1.0001); f <- floor(x); i <- c(row(x))
  a <- logq[cbind(i, c(f) + 1)]; b <- logq[cbind(i, c(f) + 2)]; matrix(ifelse(a < -900, 0, exp(a + (b - a) * c(x - f))), p)
}
simulated <- function(s, t, logq, reads) {
  p <- nrow(logq); nA <- if (reads) s$n else s$nA; nB <- if (reads) s$n else s$nB; g <- rep(0:1, c(nA, nB)); lfc <- numeric(p)
  if (s$direction == "dominant") lfc[which.max(t$meanRel)] <- s$effect
  else if (s$effect > 0) { k <- floor(s$share * p + 0.5); lfc[sample(p, k)] <- s$effect * if (s$direction == "up") 1 else rep_len(c(1, -1), k) }
  batch <- if (isTRUE(s$batch)) as.numeric(c(seq_len(nA) > round(0.75 * nA), seq_len(nB) <= round(0.75 * nB))) else numeric(nA + nB)
  base <- abundance(t, logq, nA + nB); actual <- base * 2^outer(lfc, g); shift <- mean(log2(colSums(actual) / colSums(base))[g == 1])
  v <- close1(actual * 2^outer(if (isTRUE(s$batch)) rnorm(p) else numeric(p), batch)); side <- ifelse(g == 1, 1, -1)
  if (reads) v <- matrix(rpois(length(v), sweep(v, 2, sample(t$depth, nA + nB, TRUE) * sqrt(s$depthRatio)^side, "*")), p)
  else {
    cut <- sweep(v, 2, sample(t$lod, nA + nB, TRUE) * s$lodFactor * sqrt(s$lodRatio)^side, "<")
    v <- switch(as.character(s$precision), full = v, shipped = ifelse(v >= 1e-5, round(v, 6), signif(v, 7)), round(v, 4)); v[cut] <- 0
  }
  analyse(v, g, lfc, shift, if (reads) 0.1 else s$minPrevalence, if (s$route == "design-batch") batch)
}

# ---- real tables
load_example <- function(f, field) {
  e <- fromJSON(example_path(f), simplifyVector = FALSE); meta <- function(k) unname(sapply(e$samples, function(s) { v <- e$metadata[[s]][[k]]; if (is.null(v)) "" else v }))
  list(m = do.call(rbind, lapply(e$counts, unlist)), lineage = t(sapply(e$features, function(x) unlist(e$taxonomy[[x]]))), case = meta(field) == "CRC", study = meta("study"))
}
french <- load_example("crc_zeller", "Group"); five <- load_example("crc_multistudy", "study_condition"); yu <- five$m[, five$study == "YuJ_2015"]
changed <- function(x, nA, nB, name) {
  n <- nA + nB; p <- nrow(x); effect <- if (name == "8fold") 3 else 2; lod <- apply(x, 2, function(v) min(v[v > 0])); s <- sample(n); g <- rep(0:1, c(nA, nB)); y <- x[, s]
  k <- sample(p, floor(0.1 * p + 0.5)); lfc <- numeric(p); lfc[k] <- rep_len(c(effect, -effect), length(k))
  for (i in k) if (name == "4fold_zeros_kept") y[i, g == 1] <- y[i, g == 1] * 2^lfc[i] else {
    h <- g == (lfc[i] < 0); v <- y[i, h] / 2^effect; v[v < lod[s][h]] <- 0; y[i, h] <- v
  }
  r <- log2(colSums(y) / colSums(x[, s])); analyse(close1(y), g, lfc, mean(r[g == 1]) - mean(r[g == 0]), 0.1)
}
permuted <- function(id, d, samples, level, within) { # ranks and CLR values stay, only the group sums change
  m <- close1(rowsum(d$m[, samples], apply(d$lineage[, 1:(if (level == "Genus") 6 else 7)], 1, paste, collapse = "|"), reorder = FALSE)); x <- close1(m[rowMeans(m > 0) >= 0.1, ])
  g <- d$case[samples]; block <- if (within) d$study[samples] else rep("all", length(g)); n <- length(g); nB <- sum(g); nA <- n - nB
  y <- clr(x); y <- y - rowMeans(y); y2 <- y^2; r <- t(apply(x, 1, rank)); s <- sqrt(nA * nB / 12 * (n + 1 - apply(r, 1, function(z) { k <- table(z); sum(k^3 - k) }) / (n * (n - 1))))
  if (within) { Q <- qr(model.matrix(~ factor(block))); e <- t(qr.resid(Q, t(y))) }
  summarise(paste0(id, "_", level), lapply(seq_len(PERMUTATIONS), function(i) {
    h <- g; for (k in split(seq_len(n), block)) h[k] <- g[k][sample.int(length(k))]
    sB <- rowSums(y[, h]); qB <- rowSums(y2[, h]); mB <- sB / nB; mA <- -sB / nA; vB <- (qB - nB * mB^2) / (nB - 1) / nB; vA <- (rowSums(y2) - qB - nA * mA^2) / (nA - 1) / nA
    t <- (mB - mA) / sqrt(vA + vB); d <- rowSums(r[, h]) - nB * (nB + 1) / 2 - nA * nB / 2
    w1 <- sig(2 * pt(-abs(t), (vA + vB)^2 / (vA^2 / (nA - 1) + vB^2 / (nB - 1))), sign(t)); w2 <- sig(2 * pnorm(-pmax(0, abs(d) - 0.5) / s), sign(d))
    any <- cbind(clr_t = any(w1 != 0), wilcox = any(w2 != 0), consensus = any(w1 != 0 & w1 == w2))
    if (within) { z <- qr.resid(Q, as.numeric(h)); b <- c(e %*% z) / sum(z^2); df <- n - Q$rank - 1; any <- cbind(any, clr_lm = any(sig(2 * pt(-abs(b) / sqrt((rowSums(e^2) - b^2 * sum(z^2)) / df / sum(z^2)), df), sign(b)) != 0)) }
    rownames(any) <- "any_call"; any
  }))
}

# ---- all of them
rows <- function(d) lapply(seq_len(nrow(d)), function(i) as.list(d[i, ]))
jobs <- c(
  lapply(rows(conditions$metagenomic), function(s) function() { t <- templates[[s$template]]; q <- with_zeros(t, s$zeroPower); summarise(s$id, lapply(seq_len(s$runs), function(i) simulated(s, t, q, FALSE))) }),
  lapply(rows(conditions$shared), function(s) function() { t <- templates[[s$template]]; summarise(paste0("16s_", s$id), lapply(seq_len(s$runs), function(i) simulated(s, t, t$logq, TRUE))) }),
  unlist(lapply(list(list("real_genus", templates$genus$rel, 88, 53), list("real_yu", yu[rowSums(yu) > 0, ], 53, 75), list("real_five", five$m, 260, 291)), function(d)
    lapply(c("4fold", "8fold", "4fold_zeros_kept"), function(k) function() summarise(paste0(d[[1]], "_", k), lapply(1:500, function(i) changed(d[[2]], d[[3]], d[[4]], k))))), recursive = FALSE),
  unlist(lapply(c("Genus", "Species"), function(k) c(
    function() permuted("french", french, seq_along(french$case), k, FALSE), function() permuted("five_overall", five, seq_along(five$case), k, FALSE), function() permuted("five_within", five, seq_along(five$case), k, TRUE),
    lapply(unique(five$study), function(s) function() permuted(s, five, which(five$study == s), k, FALSE)))), recursive = FALSE))
RNGkind("L'Ecuyer-CMRG"); set.seed(20270101)
done <- mclapply(jobs, function(f) f(), mc.cores = CORES, mc.preschedule = FALSE)
stopifnot(all(sapply(done, is.data.frame))); mine <- do.call(rbind, done)

R <- read.delim("results.tsv"); P <- read.delim("permutations.tsv")
long <- do.call(rbind, lapply(c("any_call", "fdr", "sensitivity", "fdr_relative"), function(m) data.frame(condition = R$scenario, rule = R$rule, measure = m, app = R[[m]], app_se = R[[paste0(m, "_se")]])))
long <- rbind(long, data.frame(condition = paste0(sub("_adjusted", "", P$table), "_", P$rank), rule = P$rule, measure = "any_call", app = P$any_call, app_se = P$any_call_se))
a <- merge(long, mine, sort = FALSE); a <- a[a$measure %in% c("any_call", "sensitivity") | !grepl("_null", a$condition), ]
a$z <- (a$value - a$app) / sqrt(a$se^2 + a$app_se^2); a$z[!is.finite(a$z)] <- NA
f <- function(v) formatC(v, digits = 4, format = "f")
write.table(data.frame(a[1:3], app = f(a$app), app_se = f(a$app_se), runs = a$runs, replicate = f(a$value), replicate_se = f(a$se), z = ifelse(is.na(a$z), "NA", formatC(a$z, digits = 2, format = "f"))), "replicate.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
cat(sprintf("%d conditions, %d percentages: SD of z %.2f, mean %.2f; |z| above 2 in %.1f%%, largest %.1f. Missing here: %d\n",
  length(unique(a$condition)), nrow(a), sd(a$z, na.rm = TRUE), mean(a$z, na.rm = TRUE), 100 * mean(abs(a$z) > 2, na.rm = TRUE), max(abs(a$z), na.rm = TRUE), length(setdiff(long$condition, mine$condition))))
