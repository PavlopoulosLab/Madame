# Values of R for the gamma and beta functions of app/src/lib/stats/special.ts, on a grid from everyday to extreme arguments.
# Run in this folder: Rscript reference.R   (base R only)
d <- function(...) format(c(...), digits = 17)
x <- c(1e-5, .1, .5, 1, 1.5, 2, 3.7, 9.99, 10, 42, 1e3, 1e6, 1e9); g <- data.frame(f = "lgamma", x = x, a = 0, b = 0, value = lgamma(x))
ab <- expand.grid(a = c(.01, .5, 1, 2.5, 30, 1e3, 1e5), b = c(.01, .5, 1, 7, 200, 1e5), x = c(1e-12, 1e-4, .05, .3, .5, .9, .999))
g <- rbind(g, with(ab, data.frame(f = "ibeta", x, a, b, value = pbeta(x, a, b))))
# arguments near the mean of the distribution, where large a and b matter
nr <- expand.grid(a = c(20, 1e3, 1e5), b = c(20, 1e3, 1e5), k = c(-3, -1, 0, 1, 3)); nr$x <- with(nr, a / (a + b) + k * sqrt(a * b / (a + b)^2 / (a + b + 1)))
nr <- nr[nr$x > 0 & nr$x < 1, ]; g <- rbind(g, with(nr, data.frame(f = "ibeta", x, a, b, value = pbeta(x, a, b))))
ga <- expand.grid(a = c(.01, .5, 1, 4.5, 50, 1e3, 1e5), r = c(1e-6, .01, .5, .95, 1, 1.05, 2, 8)); ga$x <- ga$a * ga$r
g <- rbind(g, with(ga, data.frame(f = "gammaP", x, a, b = 0, value = pgamma(x, a))), with(ga, data.frame(f = "gammaQ", x, a, b = 0, value = pgamma(x, a, lower.tail = FALSE))))
z <- c(.1, 1, 1.96, 5, 10, 30, 37); g <- rbind(g, data.frame(f = "zTwoSided", x = z, a = 0, b = 0, value = 2 * pnorm(-z)))
t <- expand.grid(x = c(.1, 2, 12, 80), a = c(1, 2.3, 30, 1e4)); g <- rbind(g, with(t, data.frame(f = "tTwoSided", x, a, b = 0, value = 2 * pt(-x, a))))
f <- expand.grid(x = c(.2, 1, 3, 40), a = c(1, 5), b = c(2, 60, 5000)); g <- rbind(g, with(f, data.frame(f = "fUpper", x, a, b, value = pf(x, a, b, lower.tail = FALSE))))
g[-1] <- lapply(g[-1], function(v) sprintf("%.17g", v)); write.table(g, "reference.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
cat(nrow(g), "values,", R.version.string, "\n")
