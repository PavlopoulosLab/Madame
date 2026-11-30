.libPaths(c(normalizePath("Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(TaxSEA); library(jsonlite) })
r <- read.delim("enrichment/ranks.tsv", check.names = FALSE)
clean <- function(x) gsub("[][]", "", x)
ranks <- setNames(r$effect, clean(r$taxon))
sets <- lapply(fromJSON("enrichment/sets.json", simplifyVector = TRUE), clean)
m <- read.delim("enrichment/madame.tsv")
res <- list()
for (lib in unique(m$library)) {
  ids <- m$set[m$library == lib]
  out <- TaxSEA(taxon_ranks = ranks, custom_db = sets[ids], min_set_size = 5, max_set_size = 1000)
  out <- if (is.data.frame(out)) out else out[[1]]
  res[[lib]] <- data.frame(set = out$taxonSetName, D_taxsea = out$Test_statistic, p_taxsea = out$PValue, q_taxsea = out$FDR, median_taxsea = out$median_rank_of_set_members)
}
t <- do.call(rbind, res)
d <- merge(m, t, by = "set")
cat(sprintf("sets compared: %d of %d\n", nrow(d), nrow(m)))
cat(sprintf("max |D diff| = %.2e, max |p diff| = %.2e, max |FDR diff| = %.2e\n", max(abs(d$D - d$D_taxsea)), max(abs(d$p - d$p_taxsea)), max(abs(d$q - d$q_taxsea))))
cat(sprintf("Spearman(-log10 p) = %.6f; significant at FDR<0.05: MADAME %d, TaxSEA %d, both %d\n", cor(-log10(d$p), -log10(d$p_taxsea), method = "spearman"), sum(d$q < 0.05), sum(d$q_taxsea < 0.05), sum(d$q < 0.05 & d$q_taxsea < 0.05)))
write.table(d, "enrichment/comparison.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
writeLines(sprintf("TaxSEA %s", packageVersion("TaxSEA")), "enrichment/taxsea_version.txt")
print(head(d[order(d$p), c("set", "size", "D", "D_taxsea", "p", "p_taxsea", "q", "q_taxsea")], 6), digits = 4)
