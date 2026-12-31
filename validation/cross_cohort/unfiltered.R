# Species table before the 10% prevalence filter: CRC_abd of the MMUPHin package, the source of crc_multistudy.json.
# Rscript cross_cohort/unfiltered.R OUTDIR   (from validation/)
.libPaths(c("Rlib", .libPaths()))
out <- commandArgs(TRUE)[1]
e <- new.env(); data("CRC_abd", package = "MMUPHin", envir = e)
write.table(signif(e$CRC_abd, 7), file.path(out, "unfiltered.tsv"), sep = "\t", quote = FALSE, col.names = NA)
