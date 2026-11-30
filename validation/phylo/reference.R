# Reference values for MADAME's phylogenetic diversity: phyloseq UniFrac, GUniFrac, picante::pd on GlobalPatterns.
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(phyloseq); library(ape); library(picante); library(GUniFrac); library(jsonlite) })
data(GlobalPatterns)
set.seed(1)
cat("rooted:", is.rooted(phy_tree(GlobalPatterns)), " tips:", ntaxa(GlobalPatterns), "\n")
run <- function(ps, tag) {
  otu <- as(otu_table(ps), "matrix"); if (!taxa_are_rows(ps)) otu <- t(otu)
  tr <- phy_tree(ps)
  uw <- as.matrix(UniFrac(ps, weighted = FALSE))
  w  <- as.matrix(UniFrac(ps, weighted = TRUE, normalized = TRUE))
  g  <- GUniFrac(t(otu), tr, alpha = c(0.5))$unifracs[, , "d_0.5"]
  pdv <- pd(t(otu), tr, include.root = TRUE)$PD
  list(tag = tag, samples = colnames(otu), unweighted = uw, weighted = w, gunifrac = g, pd = pdv)
}
full <- run(GlobalPatterns, "all taxa")
bac <- prune_taxa(tax_table(GlobalPatterns)[, "Phylum"] %in% "Bacteroidetes", GlobalPatterns)
bac <- prune_samples(sample_sums(bac) > 0, bac)
sub <- run(bac, "Bacteroidetes only")
# inputs for MADAME: full table + full tree; the subset run uses the full tree with only the Bacteroidetes rows
otu <- as(otu_table(GlobalPatterns), "matrix")
write.table(data.frame(`#OTU ID` = rownames(otu), otu, check.names = FALSE), "gp_otu.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
writeLines(taxa_names(bac), "gp_bacteroidetes_ids.txt")
write.tree(phy_tree(GlobalPatterns), "gp_tree.nwk")
write_json(list(full = full, sub = sub), "reference.json", digits = NA, matrix = "rowmajor")
cat("done\n")
