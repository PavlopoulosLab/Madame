# Step 2a: glmnet and e1071 at the same values. R_LIBS=Rlib Rscript model_parameters/reference.R OUTDIR   (from validation/)
suppressPackageStartupMessages({ library(glmnet); library(e1071); library(jsonlite) })
out <- commandArgs(TRUE)[1]; read <- function(f, ...) fromJSON(sprintf("%s/%s.json", out, f), ...)
tables <- read("tables"); fixed <- read("fixed", simplifyVector = FALSE); search <- read("search", simplifyVector = FALSE)
LINEAR <- c("lasso", "enet", "ridge"); num <- function(v) as.numeric(unlist(v)); mix <- function(s) switch(s$id, lasso = 1, ridge = 0, if (is.null(s$params$alpha)) 0.5 else num(s$params$alpha))
fits <- function(X, y, alpha, lambda) glmnet(X, y, family = "binomial", alpha = alpha, lambda = sort(unique(c(10^seq(3, log10(max(lambda)), length.out = 30), lambda)), decreasing = TRUE), standardize = FALSE, thresh = 1e-14, maxit = 1e7)
prob <- function(m, X, l) as.numeric(predict(m, X, s = l, type = "response"))
machine <- function(X, y, Xt, s, C, g) { m <- svm(X, factor(y, 0:1), scale = FALSE, kernel = if (s$id == "svm_linear") "linear" else "radial", cost = C, gamma = g, tolerance = 1e-6)
  d <- attr(predict(m, Xt, decision.values = TRUE), "decision.values"); as.numeric(d) * ifelse(colnames(d) == "1/0", 1, -1) }
# [["gamma"]] and not $gamma, which would also find gammaScale
gammas <- function(X, s) if (s$id == "svm_linear") 1 else if (!is.null(s$params[["gamma"]])) num(s$params[["gamma"]]) else num(s$params$gammaScale) / (ncol(X) * mean((X - mean(X))^2))
auroc <- function(s, y) { r <- rank(s); n1 <- sum(y); (sum(r[y == 1]) - n1 * (n1 + 1) / 2) / (n1 * sum(1 - y)) }

worst <- list()
for (s in fixed) if (s$id != "boosting") { t <- tables[[s$table]]; colnames(t$X) <- colnames(t$Xt) <- paste0("x", seq_len(ncol(t$X)))
  ref <- if (s$id %in% LINEAR) prob(fits(t$X, t$y, mix(s), num(s$params$lambda)), t$Xt, num(s$params$lambda)) else machine(t$X, t$y, t$Xt, s, num(s$params$C), gammas(t$X, s))
  d <- max(abs(ref - num(s$score))) / if (s$id %in% LINEAR) 1 else max(abs(ref)); worst[[s$id]] <- c(worst[[s$id]], d) }
cat("one value of each parameter: largest difference for 1,000 new samples (probability; decision value relative to the largest one)\n")
for (id in names(worst)) cat(sprintf("  %-11s %2d fits  %.1e\n", id, length(worst[[id]]), max(worst[[id]])))

cat("search in the inner folds: chosen values\n")
for (s in search) { t <- tables[[s$table]]; p <- s$params; y <- t$y
  grid <- if (s$id %in% LINEAR) { l <- if (is.null(p$penalties)) sort(num(p$lambda), decreasing = TRUE) else seq_len(num(p$penalties)); expand.grid(b = l, a = sort(mix(s), decreasing = TRUE)) } else expand.grid(b = seq_along(gammas(t$X, s)), a = sort(num(p$C)))
  path <- function(X, y) { m <- max(abs(crossprod(X, y - mean(y)))) / length(y); m * (if (nrow(t$X) > ncol(t$X)) 1e-4 else 1e-2)^((grid$b - 1) / (nrow(grid) - 1)) }
  run <- function(X, y, Xt) { colnames(X) <- colnames(Xt) <- paste0("x", seq_len(ncol(X)))
    if (!is.null(p$penalties)) { l <- path(X, y); m <- fits(X, y, 1, l); end <- l[max(5, match(TRUE, sapply(l, function(v) { q <- prob(m, X, v); 1 + sum(log(ifelse(y == 1, q, 1 - q))) / (-sum(log(ifelse(y == 1, mean(y), 1 - mean(y))))) }) > 0.999, nomatch = length(l)))]; return(sapply(pmax(l, end), function(v) prob(m, Xt, v))) }
    if (s$id %in% LINEAR) do.call(cbind, lapply(unique(grid$a), function(a) { l <- unique(grid$b); m <- fits(X, y, a, l); sapply(l, function(v) prob(m, Xt, v)) }))
    else sapply(seq_len(nrow(grid)), function(k) machine(X, y, Xt, s, grid$a[k], gammas(X, s)[grid$b[k]])) }
  f <- t$folds; mean_auc <- rowMeans(sapply(seq_along(f$y), function(k) { v <- run(f$X[[k]], f$y[[k]], f$Xt[[k]]); apply(v, 2, auroc, f$yt[[k]]) }))
  best <- which(mean_auc >= max(mean_auc) - 1e-12)[1]; second <- sort(mean_auc, decreasing = TRUE)[2]
  mine <- if (!is.null(p$penalties)) which.min(abs(log(num(s$path) / s$tuned$lambda))) else if (s$id %in% LINEAR) which(abs(grid$b - s$tuned$lambda) < 1e-12 & abs(grid$a - s$tuned$alpha) < 1e-12) else which(abs(grid$a - s$tuned$C) < 1e-12 & abs(gammas(t$X, s)[grid$b] / (if (s$id == "svm_linear") 1 else s$tuned[["gamma"]]) - 1) < 1e-9)
  d <- max(abs(run(t$X, y, t$Xt)[, mine] - num(s$score))); cat(sprintf("  %-8s %-11s %-18s setting %2d of %2d, reference %2d (mean AUROC of the two: %.5f and %.5f); scores of new samples within %.1e\n", s$table, s$id, paste(names(p), collapse = ", "), mine, nrow(grid), best, mean_auc[mine], mean_auc[best], d)) }

# with its own path: a list of penalties given by the user is never cut short in glmnet
cat("number of penalties until 99.9% of the deviance is explained\n")
for (s in read("ends", simplifyVector = FALSE)) { X <- if (is.null(s$X)) tables[[s$table]]$X else do.call(rbind, lapply(s$X, num))
  m <- suppressWarnings(glmnet(X, num(s$y), family = "binomial", alpha = s$alpha, nlambda = 60, lambda.min.ratio = 1e-4, standardize = FALSE, control = list(thresh = 1e-12, maxit = 1e7, fdev = 0)))
  cat(sprintf("  %-9s alpha %.1f  MADAME %2d of 60, glmnet %2d\n", s$table, s$alpha, s$fits, length(m$lambda))) }
