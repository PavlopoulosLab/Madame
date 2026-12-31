.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(breakaway); library(jsonlite) })
set.seed(4); out <- list()
for (k in 1:5) {
  n <- 30; g <- rep(0:1, each = n / 2); x <- rnorm(n)
  ses <- runif(n, 3, 15); chats <- 100 + 12 * g + 4 * x + rnorm(n, 0, sqrt(25 + ses^2))
  X <- cbind(1, g, x); b <- betta(chats, ses, X)
  W <- diag(1 / (b$ssq_u + ses^2)); ll <- -0.5 * (sum(log(b$ssq_u + ses^2) + (chats - X %*% b$table[, 1])^2 / (b$ssq_u + ses^2)) + log(det(t(X) %*% W %*% X)))
  out[[k]] <- list(chats = chats, ses = ses, X = X, beta = b$table[, 1], se = sqrt(diag(b$cov)), se_table = b$table[, 2], ssq_u = b$ssq_u, global_p = b$global[2], hom_p = b$homogeneity[2], ll = ll)
}
write_json(out, "betta_sim.json", digits = NA, matrix = "rowmajor", auto_unbox = TRUE)
