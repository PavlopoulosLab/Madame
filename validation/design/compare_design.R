kappa <- function(a, b) { po <- mean(a == b); pe <- mean(a) * mean(b) + mean(!a) * mean(!b); if (pe == 1) 1 else (po - pe) / (1 - pe) }
lab <- c(A = "~ diagnosis + age + sex (IBD vs control)", B = "~ age + sex (continuous: per SD of age)", C = "~ subtype + age (CD vs control, 3 levels)", D = "~ side + subject (paired, 72 subjects)")
meth <- c(clr_lm = "CLR linear model vs lm()", prev = "Prevalence logistic vs glm(binomial)", linda = "LinDA (covariates) vs linda(formula)", aldex_glm = "ALDEx2-glm-like vs aldex.glm")
rows <- list()
for (cs in names(lab)) {
  m <- read.delim(sprintf("design/%s_madame.tsv", cs), check.names = FALSE); r <- read.delim(sprintf("design/%s_reference.tsv", cs), check.names = FALSE)
  d <- merge(m, r, by = "feature", suffixes = c(".m", ".r"))
  for (id in names(meth)) {
    if (is.null(d[[paste0(id, "_effect.m")]])) next  # the prevalence model does not run with a blocking factor
    em <- d[[paste0(id, "_effect.m")]]; er <- d[[paste0(id, "_effect.r")]]; pm <- d[[paste0(id, "_p.m")]]; pr <- d[[paste0(id, "_p.r")]]
    sm <- d[[paste0(id, "_q.m")]] < 0.05; sr <- d[[paste0(id, "_q.r")]] < 0.05; sm[is.na(sm)] <- FALSE; sr[is.na(sr)] <- FALSE
    rows[[length(rows) + 1]] <- data.frame(case = cs, design = lab[cs], method = meth[id], features = nrow(d),
      effect_r = cor(em, er, use = "complete.obs"), max_abs_effect_diff = max(abs(em - er), na.rm = TRUE),
      logp_rho = cor(-log10(pm), -log10(pr), method = "spearman", use = "complete.obs"), max_abs_p_diff = max(abs(pm - pr), na.rm = TRUE),
      sig_madame = sum(sm), sig_reference = sum(sr), kappa = kappa(sm, sr))
  }
}
res <- do.call(rbind, rows)
write.table(res, "design/agreement.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
options(width = 220); print(res[, -2], digits = 4, row.names = FALSE)
