# vegan::metaMDS on the distance matrices written by nmds/compare.ts; writes nmds/agreement.tsv
.libPaths(c("Rlib", .libPaths()))
suppressMessages(library(vegan))
m <- read.delim("nmds/madame.tsv")
m$metaMDS_stress <- vapply(m$dataset, function(d) {
  D <- as.dist(as.matrix(read.table(sprintf("build/nmds_%s.tsv", d))))
  set.seed(1)
  round(metaMDS(D, k = 2, trymax = 50, trace = 0)$stress, 4)
}, numeric(1))
m$difference <- round(m$madame_stress - m$metaMDS_stress, 4)
write.table(m, "nmds/agreement.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
print(m, row.names = FALSE)
