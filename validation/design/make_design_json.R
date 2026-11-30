a <- read.delim("design/agreement.tsv", check.names = FALSE)
nz <- if (file.exists("design/aldexglm_noise_D.tsv")) scan("design/aldexglm_noise_D.tsv", quiet = TRUE) else c(NA, NA, NA)
designs <- unique(a$design)
meth <- lapply(split(a, a$method), function(x) sprintf('{"method":"%s","minEffectR":%.4f,"maxEffectDiff":%.3g,"minLogpRho":%.4f,"minKappa":%.3f}', x$method[1], min(x$effect_r), max(x$max_abs_effect_diff), min(x$logp_rho), min(x$kappa)))
note <- if (!is.na(nz[1])) sprintf("on the paired design two runs of aldex.glm with different seeds agree with effect r = %.3f and −log10 p ρ = %.3f, the same order as MADAME vs aldex.glm.", nz[1], nz[2]) else "seed-to-seed comparison not run."
json <- sprintf('{"generated":"%s","designs":[%s],"methods":[%s],"aldexNote":"%s"}', format(Sys.Date()), paste0('"', designs, '"', collapse = ","), paste(meth, collapse = ","), note)
writeLines(json, "../app/src/data/validation_design.json"); cat("validation_design.json written\n")
