# SparCC reference: SpiecEasi on amgut1.filt (American Gut, 289 samples x 127 OTUs).
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(SpiecEasi); library(jsonlite) })
data(amgut1.filt)
X <- amgut1.filt                                    # samples x taxa counts
# deterministic core: sparccinner on fixed fractions (counts + 1, closed)
frac <- t(apply(X + 1, 1, function(r) r / sum(r)))
inner <- SpiecEasi:::sparccinner(frac, iter = 10, th = 0.1)$Cor
# full SparCC (Dirichlet draws): two seeds, to show the method's own Monte Carlo noise
set.seed(1); s1 <- sparcc(X)$Cor
set.seed(2); s2 <- sparcc(X)$Cor
write.table(t(X), "amgut_counts.tsv", sep = "\t", quote = FALSE, col.names = NA)
write_json(list(inner = inner, s1 = s1, s2 = s2, taxa = colnames(X)), "reference.json", digits = NA, matrix = "rowmajor")
cat("done", dim(X), "\n")
