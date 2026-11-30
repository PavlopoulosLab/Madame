.libPaths(c(normalizePath("Rlib"), .libPaths())); suppressPackageStartupMessages(library(decontam))
x <- as.matrix(read.delim("decontam/counts.tsv", row.names = 1, check.names = FALSE)); rownames(x) <- readLines("decontam/taxa_order.tsv")
md <- read.delim("decontam/meta.tsv", row.names = 1, stringsAsFactors = FALSE)[colnames(x), ]
keep <- md$sample_type != "mock"; x <- x[, keep]; md <- md[keep, ]
neg <- md$sample_type == "blank"; conc <- md$dna_conc_ng_ul
m <- read.delim("decontam/madame.tsv", stringsAsFactors = FALSE)
truth <- read.delim("decontam/truth.tsv")
rows <- list()
for (method in c("prevalence", "frequency", "combined")) for (b in c("none", "batch")) {
  r <- suppressWarnings(isContaminant(t(x), conc = conc, neg = neg, method = method, threshold = 0.1, batch = if (b == "batch") md$extraction_batch else NULL))
  mm <- m[m$method == method & m$batch == b, ]; mm <- mm[match(rownames(r), mm$taxon), ]
  num <- function(v) suppressWarnings(as.numeric(v))
  dd <- function(a, b) { ok <- !is.na(a) & !is.na(b); if (!any(ok)) NA else max(abs(a[ok] - b[ok])) }
  agreeNA <- all(is.na(num(mm$p)) == is.na(r$p))
  tc <- truth$truth[match(rownames(r), truth$taxon)] == "contaminant"
  rows[[length(rows) + 1]] <- data.frame(method = method, batch = b, max_dp_freq = dd(num(mm$p_freq), r$p.freq), max_dp_prev = dd(num(mm$p_prev), r$p.prev), max_dp = dd(num(mm$p), r$p),
    same_NA = agreeNA, calls_madame = sum(mm$contaminant == "true"), calls_decontam = sum(r$contaminant), identical_calls = all((mm$contaminant == "true") == r$contaminant),
    true_contaminants_found = sum(r$contaminant & tc), of = sum(tc), false_flags = sum(r$contaminant & !tc))
}
res <- do.call(rbind, rows); options(width = 200); print(res, digits = 3, row.names = FALSE)
write.table(res, "decontam/agreement.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
writeLines(sprintf("decontam %s", packageVersion("decontam")), "decontam/version.txt")
