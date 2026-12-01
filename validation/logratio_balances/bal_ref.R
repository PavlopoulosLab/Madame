# Reference for MADAME's log-ratio balances: coda4microbiome::coda_glmnet (Calle et al. 2023) on the same matrices.
#   Rscript logratio_balances/bal_ref.R ref       -> fold ids + coda_glmnet / cv.glmnet results
#   Rscript logratio_balances/bal_ref.R compare [out.md]  -> agreement with MADAME (after node build/bal_run.mjs run)
.libPaths(c("/Users/gpavlopoulos/Documents/GitHub/Madame/validation/Rlib", .libPaths()))
suppressMessages({ library(coda4microbiome); library(glmnet); library(pROC) })
dir <- "logratio_balances"
mode <- commandArgs(TRUE)[1]
cases <- list(dietswap = 10, smokers = 10, ibd_auc = 5, ibd_gauss = 10)
rd <- function(f) read.delim(file.path(dir, f), check.names = FALSE)
wr <- function(d, f) write.table(d, file.path(dir, f), sep = "\t", quote = FALSE, row.names = FALSE)
out <- c()
for (id in names(cases)) {
  nfolds <- cases[[id]]
  X <- rd(paste0(id, "_x.tsv")); x <- as.matrix(X[, -1]); rownames(x) <- X[[1]]
  y <- rd(paste0(id, "_y.tsv"))$y
  bin <- length(unique(y)) == 2
  seed <- 20231 + match(id, names(cases))
  if (mode == "ref") {
    # coda_glmnet draws its folds with cv.glmnet's sample(rep(seq(nfolds), length = N)); reproduce them from the seed
    set.seed(seed); foldid <- sample(rep(seq(nfolds), length = nrow(x)))
    set.seed(seed); res <- suppressWarnings(coda_glmnet(x, if (bin) factor(y) else y, nfolds = nfolds, showPlots = FALSE))
    # the same model, opened up: cv.glmnet with those folds as coda_glmnet calls it (keep = TRUE for out-of-fold predictions),
    # and once more with glmnet's convergence threshold tightened from 1e-7 to 1e-14 (the exact optimum)
    lr <- logratios_matrix(coda4microbiome:::impute_zeros(x)); lrX <- lr[[1]]; id2 <- lr[[2]]
    fitcv <- function(...) suppressWarnings(if (bin) cv.glmnet(lrX, y, family = "binomial", alpha = 0.9, type.measure = "auc", foldid = foldid, keep = TRUE, ...)
                                            else cv.glmnet(lrX, y, alpha = 0.9, type.measure = "deviance", foldid = foldid, keep = TRUE, ...))
    cv <- fitcv(); cvt <- fitcv(control = list(thresh = 1e-14, maxit = 1e7))
    contrast <- function(cv, s) { b <- as.vector(coef(cv, s = s)); cl <- b[-1]; cc <- rep(0, ncol(x))
      for (i in seq_along(cl)) { cc[id2[i, 1]] <- cc[id2[i, 1]] + cl[i]; cc[id2[i, 2]] <- cc[id2[i, 2]] - cl[i] }
      list(a0 = b[1], c = cc, nr = sum(cl != 0)) }
    k <- contrast(cv, "lambda.1se"); kt <- contrast(cvt, "lambda.1se"); kmt <- contrast(cvt, "lambda.min")
    stopifnot(identical(colnames(x)[abs(k$c) > 0], res$taxa.name))  # same model as coda_glmnet itself
    stopifnot(isTRUE(all.equal(2 * k$c[abs(k$c) > 0] / sum(abs(k$c)), res$`log-contrast coefficients`)))
    idrow <- max(which(cv$glmnet.fit$lambda >= cv$lambda.1se))
    pred <- as.numeric(predict(cv, lrX, s = "lambda.1se"))
    wr(data.frame(sample = rownames(x), fold = foldid), paste0(id, "_foldid.tsv"))
    wr(data.frame(lambda = cv$lambda, cvm = cv$cvm, cvsd = cv$cvsd, nzero = cv$nzero, cvm_tight = cvt$cvm, cvsd_tight = cvt$cvsd), paste0(id, "_ref_cv.tsv"))
    wr(data.frame(taxon = colnames(x), coef = k$c, coef_tight = kt$c, coef_min_tight = kmt$c), paste0(id, "_ref_coef.tsv"))
    wr(data.frame(sample = rownames(x), pred = pred, cv_pred = cv$fit.preval[, idrow]), paste0(id, "_ref_pred.tsv"))
    s <- c(measure = unname(cv$name), nlambda = length(cv$lambda), i1se = idrow, i1se_tight = match(cvt$lambda.1se, cvt$lambda),
           imin = match(cv$lambda.min, cv$lambda), imin_tight = match(cvt$lambda.min, cvt$lambda), intercept = k$a0, ntaxa = length(res$taxa.name), nratios = k$nr,
           apparent = if (bin) res$`apparent AUC` else res$`apparent Rsq`,
           cv_auc = if (bin) as.numeric(auc(roc(y, cv$fit.preval[, idrow], quiet = TRUE, direction = "<"))) else NA,
           cv_cor = if (!bin) cor(cv$fit.preval[, idrow], y) else NA,
           coda_taxa = paste(res$taxa.name, collapse = ";"), coda_coef = paste(signif(res$`log-contrast coefficients`, 8), collapse = ";"))
    wr(data.frame(key = names(s), value = s), paste0(id, "_ref_summary.tsv"))
    cat(id, ":", cv$name, length(cv$lambda), "lambdas, 1se idx", idrow, ",", length(res$taxa.name), "taxa\n")
  } else {
    rs <- rd(paste0(id, "_ref_summary.tsv")); ms <- rd(paste0(id, "_madame_summary.tsv"))
    R <- setNames(rs$value, rs$key); M <- setNames(ms$value, ms$key); num <- function(v) as.numeric(v)
    rc <- rd(paste0(id, "_ref_cv.tsv")); mc <- rd(paste0(id, "_madame_cv.tsv"))
    rk <- rd(paste0(id, "_ref_coef.tsv")); mk <- rd(paste0(id, "_madame_coef.tsv"))
    rp <- rd(paste0(id, "_ref_pred.tsv")); mp <- rd(paste0(id, "_madame_pred.tsv"))
    stopifnot(nrow(rc) == nrow(mc))
    nrm <- function(v) if (sum(abs(v)) > 0) 2 * v / sum(abs(v)) else v
    sel <- function(v) paste(rk$taxon[v != 0], collapse = ";")
    md <- function(a, b) sprintf("%.1e", max(abs(a - b)))
    same1se <- R["i1se"] == M["i1se"]
    g <- id == "ibd_gauss"
    line <- c(
      sprintf("### %s: %s, n = %d, %d taxa (%d log-ratios), %d-fold CV, cv.glmnet measure: %s", id, if (g) "log(calprotectin), gaussian" else "two groups, binomial", nrow(x), ncol(x), ncol(x) * (ncol(x) - 1) / 2, nfolds, R["measure"]),
      sprintf("- λ path: %s values in both, max relative difference %s", R["nlambda"], sprintf("%.1e", max(abs(mc$lambda - rc$lambda) / rc$lambda))),
      sprintf("- cvm / cvsd over the path: MADAME vs coda_glmnet (glmnet thresh 1e-7) max |diff| %s / %s; MADAME vs glmnet thresh 1e-14 %s / %s (median %.1e); glmnet 1e-7 vs 1e-14 itself %s",
              md(mc$cvm, rc$cvm), md(mc$cvsd, rc$cvsd), md(mc$cvm, rc$cvm_tight), md(mc$cvsd, rc$cvsd_tight), median(abs(mc$cvm - rc$cvm_tight)), md(rc$cvm, rc$cvm_tight)),
      sprintf("- lambda.min index: coda_glmnet %s, tight %s, MADAME %s; lambda.1se index: coda_glmnet %s, tight %s, MADAME %s", R["imin"], R["imin_tight"], M["imin"], R["i1se"], R["i1se_tight"], M["i1se"]),
      sprintf("- signature (lambda.1se): coda_glmnet %d taxa, MADAME %d, same taxa: %s (vs tight: %s); max |diff| of normalised coefficients vs coda_glmnet %s, vs tight %s",
              sum(rk$coef != 0), sum(mk$coef != 0), identical(sel(rk$coef), sel(mk$coef)), identical(sel(rk$coef_tight), sel(mk$coef)), md(nrm(mk$coef), nrm(rk$coef)), md(nrm(mk$coef), nrm(rk$coef_tight))),
      sprintf("- signature at lambda.min (vs tight): %d vs %d taxa, same taxa: %s, max |diff| normalised coefficients %s",
              sum(rk$coef_min_tight != 0), sum(mk$coef_min != 0), identical(sel(rk$coef_min_tight), sel(mk$coef_min)), md(nrm(mk$coef_min), nrm(rk$coef_min_tight))),
      sprintf("- intercept %.6f vs %.6f; apparent %s %.6f vs %.6f; out-of-fold %s at lambda.1se %.6f vs %.6f; max |diff| linear predictor %s, out-of-fold predictor %s%s",
              num(R["intercept"]), num(M["intercept"]), if (g) "R²" else "AUC", num(R["apparent"]), num(M["apparent"]), if (g) "correlation" else "AUC",
              num(if (g) R["cv_cor"] else R["cv_auc"]), num(if (g) M["cv_cor"] else M["cv_auc"]), md(mp$pred, rp$pred), md(mp$cv_pred, rp$cv_pred),
              if (same1se) "" else " (different λ index, see above)"))
    out <- c(out, line, ""); cat(line, sep = "\n"); cat("\n")
  }
}
if (mode == "compare") writeLines(out, file.path(dir, if (is.na(commandArgs(TRUE)[2])) "agreement.md" else commandArgs(TRUE)[2]))
