# Read depth by group in R, for the values in app/src/test/depth.ts. Rscript depth_check.R
examples <- "../../app/public/examples"
depth_by_group <- function(name, field, a, b, min_depth, min_prevalence, subject = NULL) {
  d <- jsonlite::fromJSON(file.path(examples, paste0(name, ".json")))
  x <- d$counts; colnames(x) <- d$samples
  x <- x[, colSums(x) >= max(min_depth, 1)]
  x <- x[rowMeans(x > 0) >= max(min_prevalence, 1e-9), ]
  meta <- function(f) sapply(colnames(x), function(s) d$metadata[[s]][[f]])
  reads <- colSums(x); group <- meta(field)
  id <- if (is.null(subject)) colnames(x) else meta(subject)
  logs <- lapply(c(a, b), function(g) tapply(log10(reads[group == g]), id[group == g], mean))
  m <- sapply(c(a, b), function(g) mean(reads[group == g]))
  cat(sprintf("%s, %s v %s, minimum %d reads, prevalence %.1f: samples %d and %d, units %d and %d, median %.1f and %.1f, mean %.4f and %.4f, ratio %.6f, P %.8f\n",
    name, a, b, min_depth, min_prevalence, sum(group == a), sum(group == b), length(logs[[1]]), length(logs[[2]]),
    median(reads[group == a]), median(reads[group == b]), m[1], m[2], max(m) / min(m), t.test(logs[[1]], logs[[2]])$p.value))
}
depth_by_group("twins", "phenotype", "Lean", "Obese", 900, 0.1)
depth_by_group("twins", "phenotype", "Lean", "Obese", 0, 0)
# microarray signals, taken as counts only to check the means per subject
depth_by_group("dietswap", "nationality", "AAM", "AFR", 0, 0.1, "subject")
