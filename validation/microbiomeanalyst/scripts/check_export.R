# Runs the R script that MADAME exported and compares its results with those of MADAME (reproducibility item 5).
# Usage: Rscript scripts/check_export.R EXPORTS RESULTS     (EXPORTS: folder written by run_madame.ts; R library: validation/Rlib)
args <- commandArgs(FALSE)
here <- normalizePath(file.path(dirname(sub("--file=", "", grep("--file=", args, value = TRUE))), ".."))
.libPaths(c(file.path(here, "..", "Rlib"), .libPaths()))
folders <- normalizePath(commandArgs(TRUE)); rows <- list()
clean <- function(x) gsub("^_|_$", "", gsub("[^A-Za-z0-9]+", "_", x))
for (case in c("common_smokers", "common_twins")) {
  setwd(file.path(folders[1], case)); pdf(NULL)
  script <- parse("madame.R", keep.source = FALSE); change <- "none"
  if (!requireNamespace("Maaslin2", quietly = TRUE)) {  # not in the R library of this repository
    script <- script[!grepl("Maaslin2", sapply(script, function(e) paste(deparse(e), collapse = " ")))]; change <- "the two Maaslin2 commands left out (package not installed here)"
  }
  e <- new.env(parent = globalenv()); shown <- list()
  for (command in script) { v <- suppressWarnings(suppressMessages(eval(command, e))); if (inherits(v, "anova.cca") || inherits(v, "anova")) shown[[length(shown) + 1]] <- v }
  ours <- read.delim(file.path(folders[2], paste0(case, "_tests.tsv"))); values <- read.delim(file.path(folders[2], "values.tsv"))
  value <- function(q) as.numeric(values$value[paste(values$arm, values$dataset, sep = "_") == case & values$quantity == q])
  shannon <- read.delim(file.path(folders[2], paste0(case, "_shannon.tsv")))
  add <- function(what, theirs, mine, note = "") {
    stopifnot(!anyNA(mine), !anyNA(theirs), length(theirs) == length(mine))
    rows[[length(rows) + 1]] <<- data.frame(case, what, values = length(mine), largest_difference = signif(max(abs(theirs - mine)), 3), note)
  }
  lin <- e$linda_res[[1]]
  add("Shannon per sample", e$alpha$Shannon[match(shannon$sample, sub("^X(?=[0-9])", "", rownames(e$alpha), perl = TRUE))], shannon$shannon)
  add("PERMANOVA F", shown[[1]]$F[1], value("permanova_F")); add("PERMANOVA R2", shown[[1]]$R2[1], value("permanova_R2"))
  add("PERMANOVA P", shown[[1]]$`Pr(>F)`[1], value("permanova_p"), "random permutations")
  add("LinDA P", lin$pvalue[match(ours$taxon, clean(rownames(lin)))], ours$linda_p)
  add("LinDA effect", lin$log2FoldChange[match(ours$taxon, clean(rownames(lin)))], ours$linda_effect)
  w <- e$wilcox_p[match(ours$taxon, clean(names(e$wilcox_p)))]
  add("Mann-Whitney P", w, ours$mannwhitney_p, "normal approximation in both")
  for (x in list(list("script", p.adjust(w, "BH")), list("MADAME", ours$mannwhitney_q)))
    rows[[length(rows) + 1]] <- data.frame(case, what = paste("Mann-Whitney taxa with adjusted P below 0.05,", x[[1]]), values = sum(x[[2]] < 0.05), largest_difference = NA, note = "")
  al <- e$aldex_res[match(ours$taxon, clean(rownames(e$aldex_res))), ]
  add("ALDEx2 P", al$we.ep, ours$aldex_p, "random Monte Carlo draws")
  rows[[length(rows) + 1]] <- data.frame(case, what = "change needed to run the script", values = NA, largest_difference = NA, note = change)
}
write.table(do.call(rbind, rows), file.path(folders[2], "export_check.tsv"), sep = "\t", quote = FALSE, row.names = FALSE, na = "")
