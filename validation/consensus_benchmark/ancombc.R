# ANCOM-BC2 on the exported tables. Run from this folder: Rscript ancombc.R FOLDER PART PARTS
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(ANCOMBC); library(jsonlite) })
a <- commandArgs(TRUE); part <- as.integer(a[2]); parts <- as.integer(a[3])
out <- file.path(a[1], sprintf("ancombc%d.jsonl", part))
done <- if (file.exists(out)) sapply(readLines(out), function(l) { r <- fromJSON(l); paste(r$id, r$run) }) else character()
for (id in c("base", "null", "up20", "ag_base", "ag_up20")) {
  lines <- readLines(file.path(a[1], sprintf("tables_%s.jsonl", id)))
  for (k in seq(part + 1, 50, by = parts)) {
    t <- fromJSON(lines[k]); if (paste(id, t$run) %in% done) next
    x <- t$counts; dimnames(x) <- list(paste0("f", seq_len(nrow(x))), paste0("s", seq_len(ncol(x))))
    # a second column: the package drops a one-column metadata frame to a vector
    md <- data.frame(group = factor(ifelse(t$group == 1, "B", "A")), run = seq_len(ncol(x)), row.names = colnames(x))
    set.seed(1)
    r <- suppressWarnings(suppressMessages(ancombc2(data = x, meta_data = md, fix_formula = "group", p_adj_method = "BH", pseudo_sens = TRUE,
      prv_cut = 0, lib_cut = 0, struc_zero = FALSE, alpha = 0.05, n_cl = 1, verbose = FALSE)))$res
    i <- match(r$taxon, rownames(x)); L <- t$lfc[i]
    score <- function(hit) {
      hit <- which(hit %in% TRUE); d <- sign(r$lfc_groupB[hit]); l <- L[hit]
      c(length(hit), sum(l != 0 & sign(l) == d), sum(l != 0 & sign(l) != d), sum(d * (l - t$clrShift) < 0.1), sum(d * (l - t$relShift) < 0.1))
    }
    pass <- r[[grep("^passed_ss_groupB$", names(r), value = TRUE)]]
    res <- list(ancombc = score(r$q_groupB < 0.05), ancombc_ss = score(r$q_groupB < 0.05 & pass))
    cat(toJSON(list(id = id, run = t$run, tested = nrow(x), returned = nrow(r), changed = sum(t$lfc != 0), res = res), auto_unbox = TRUE), "\n", file = out, append = TRUE)
  }
}
