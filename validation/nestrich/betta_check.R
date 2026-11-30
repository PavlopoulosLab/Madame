.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(jsonlite) })
ref <- fromJSON("reference.json")
y <- ref$rich$estimate; s <- ref$rich$error; X <- cbind(1, ref$human)
ll <- function(u, beta) { W <- diag(1/(u + s^2)); -0.5 * (sum(log(u + s^2) + (y - X %*% beta)^2/(u + s^2)) + log(det(t(X) %*% W %*% X))) }
gls <- function(u) { W <- diag(1/(u + s^2)); solve(t(X) %*% W %*% X, t(X) %*% W %*% y) }
cat("R solution  u", ref$betta$ssq_u, " ll", ll(ref$betta$ssq_u, ref$betta$beta), " ll at GLS beta", ll(ref$betta$ssq_u, gls(ref$betta$ssq_u)), "\n")
cat("mine        u", 4.6087e6, " ll", ll(4.6087e6, gls(4.6087e6)), "\n")
us <- 10^seq(4, 10, by = 0.25); print(round(sapply(us, function(u) ll(u, gls(u))), 3))
print(summary(y)); print(summary(s))
