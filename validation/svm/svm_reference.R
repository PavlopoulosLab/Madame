# e1071 on the same tables, at the strict tolerance. Run from validation/svm after svm_run: R_LIBS=../Rlib Rscript svm_reference.R
library(e1071)
set <- read.table("work/settings.tsv", sep = "\t")
read <- function(t, k) as.matrix(read.table(sprintf("work/t%d_%s.tsv", t, k), sep = "\t"))
out <- file("work/e1071.tsv", "w")
put <- function(i, where, v) cat(paste(c(i, where, format(v, digits = 17, trim = TRUE)), collapse = "\t"), "\n", sep = "", file = out)
for (t in unique(set$V2)) {
  a <- read(t, "train"); b <- read(t, "test")[, -1, drop = FALSE]; y <- a[, 1]; X <- a[, -1, drop = FALSE]
  colnames(X) <- colnames(b) <- paste0("x", seq_len(ncol(X)))
  for (k in which(set$V2 == t)) {
    s <- set[k, ]
    m <- svm(X, factor(y, c(1, 0)), scale = FALSE, kernel = if (s$V3 > 0) "radial" else "linear", gamma = if (s$V3 > 0) s$V3 else 1, cost = s$V4, class.weights = c("0" = s$V5, "1" = s$V6), tolerance = 1e-8, cachesize = 500)
    f <- function(Z) { d <- attr(predict(m, Z, decision.values = TRUE), "decision.values"); if (colnames(d) == "1/0") d[, 1] else -d[, 1] }
    turn <- if (colnames(attr(predict(m, X[1:2, ], decision.values = TRUE), "decision.values")) == "1/0") 1 else -1
    coef <- numeric(nrow(X)); coef[m$index] <- m$coefs[, 1] * turn
    put(s$V1, "train", f(X)); put(s$V1, "test", f(b)); put(s$V1, "coef", coef); put(s$V1, "b", -m$rho * turn)
  }
}
close(out)
