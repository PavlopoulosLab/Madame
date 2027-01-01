# Makes the small files of curatedFixture.ts, in the form of curatedMetagenomicData. Every value is made up, also under the names of
# real studies. Rscript curatedFixture.R <folder>; the files are then written into curatedFixture.ts as base64.
set.seed(7); out <- commandArgs(TRUE)[1]
sp <- sprintf("k__Bacteria|p__P%d|c__C%d|o__O%d|f__F%d|g__Genus%d|s__Genus%d_species", 1:30 %% 3, 1:30 %% 5, 1:30 %% 8, 1:30 %% 12, 1:30, 1:30)
up <- c("k__Bacteria", unique(sub("\\|c__.*", "", sp)))
one <- function(shift = NULL) { x <- rexp(30) + 0.05; x[shift] <- x[shift] * 6; x <- round(100 * x / sum(x), 5); x[30] <- round(100 - sum(x[-30]), 5); x }
save_profile <- function(study, date, ids, P) { m <- rbind(do.call(rbind, lapply(up, function(u) colSums(P[startsWith(sp, u), , drop = FALSE]))), P); rownames(m) <- c(up, sp); colnames(m) <- ids
  n <- paste(date, study, "relative_abundance", sep = "."); e <- new.env(); assign(n, m, e); save(list = n, envir = e, file = file.path(out, paste0(n, ".rda")), compress = "bzip2") }
study <- function(name, date, pmid, country, ids, cond, site = "stool", subject = paste0(name, "_", seq_along(ids)), ...) {
  P <- sapply(cond, function(k) one(if (k %in% c("CRC", "yes")) 1:3)); if (!is.null(date)) save_profile(name, date, ids, P)
  n <- length(ids); list(P = P, m = data.frame(study_name = name, sample_id = ids, subject_id = subject, body_site = site, study_condition = cond, disease = ifelse(cond == "control", "healthy", cond),
    age = as.integer(40 + seq_len(n)), gender = rep(c("female", "male"), length.out = n), country = country, location = "A village", family = "F1", HLA = "DQB1", non_westernized = "no", PMID = pmid, BMI = 20 + seq_len(n) / 3, ORR = NA_character_,
    smoker = NA_character_, number_reads = as.integer(1e6 + seq_len(n) * 1000 + pmid), number_bases = 1e9 + seq_len(n) * 1e5 + pmid, NCBI_accession = paste0("SRR", pmid + seq_len(n)), ...)) }
cc <- rep(c("CRC", "control"), each = 6)
A <- study("AlphaA_2020", "2021-10-14", 11111111L, "ITA", sprintf("A%02d", 1:12), cc); save_profile("AlphaA_2020", "2021-03-31", "old", matrix(A$P[, 1]))
B <- study("Beta-BetaB_2021", "2021-03-31", 22222222L, "ITA", sprintf("B%02d", 1:14), c(rep(c("CRC", "control"), each = 5), rep("control", 4)))
B$P[, 11:13] <- A$P[, 7:9]; save_profile("Beta-BetaB_2021", "2021-03-31", sprintf("B%02d", 1:14), B$P) # three controls of the first study, known by their profiles
B$m$NCBI_accession[14] <- paste0("SRR9;", A$m$NCBI_accession[10]); B$m$smoker <- rep(c("yes", "no"), 7) # and one by its run
B$m$study_condition[1] <- "adenoma"
ids <- c(paste0("g", 1:5), paste0("skin", 1:4)); G <- study("GammaC_2019_a", "2021-03-31", 33333333L, "USA", ids, rep("IBD", 9), site = rep(c("stool", "skin"), c(5, 4)), subject = paste0("p", c(1, 1, 2, 2, 3, 1, 1, 2, 2)))
G$P[, 5] <- G$P[, 4]; save_profile("GammaC_2019_a", "2021-03-31", c(ids[1:8], "no metadata"), G$P); G$m$BMI <- NA # g5 is g4 again, skin4 has no profile
M <- lapply(1:3, function(k) { s <- study(c("FrankelAE_2017", "LeeKA_2022", "WindTT_2020")[k], "2021-03-31", 44444000L + 100L * k, c("USA", "GBR", "USA")[k], sprintf("m%d.%d", k, 1:8), rep(c("yes", "no"), each = 4)); s$m$ORR <- s$m$study_condition; s$m$study_condition <- "melanoma"; s$m$disease <- "melanoma"; s$m })
big <- study("LargeL_2022", NULL, 55555555L, "DEU", sprintf("%d", 1:3001), rep("control", 3001))$m; big$subject_id <- "x"; big$number_reads <- 0L; big$NCBI_accession <- NA; big$age <- NA; big$BMI <- NA; big$number_bases <- 0
none <- study("NoFile_2018", NULL, 66666666L, "FRA", c("n1", "n2"), c("CRC", "control"))$m
sampleMetadata <- do.call(rbind, c(list(A$m, B$m, G$m), M, list(big, none))); sampleMetadata$PMID <- sprintf("%d", sampleMetadata$PMID); rownames(sampleMetadata) <- NULL
save(sampleMetadata, file = file.path(out, "sampleMetadata.rda"), compress = "bzip2")
