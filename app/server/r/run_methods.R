# MADAME R backend: runs reference differential-abundance packages on a prepared job directory.
# Inputs (written by the Node server; every name is a safe token, nothing user-supplied is evaluated):
#   counts.tsv  features (F1..Fn) x samples (S1..Sm), integer counts
#   meta.tsv    sample + model variables V1..Vk (categorical levels recoded to L1..Lj)
#   spec.json   {methods: [...], main: "V1", main_type: "categorical"|"numeric", reference: "L1", contrast: "L2",
#                covariates: ["V2", ...], block: "V3" | null, alpha: 0.05, standardise: true}
# Outputs: results/<method>.tsv (feature, effect [log2; maaslin3_prev: log-odds], se, p, q, extra) and progress lines on stdout.
args <- commandArgs(trailingOnly = TRUE)
wd <- args[1]
lib <- Sys.getenv("MADAME_R_LIBS")
if (nzchar(lib)) .libPaths(c(strsplit(lib, .Platform$path.sep)[[1]], .libPaths()))
suppressPackageStartupMessages(library(jsonlite))
spec <- fromJSON(file.path(wd, "spec.json"))
x <- as.matrix(read.delim(file.path(wd, "counts.tsv"), row.names = 1, check.names = FALSE))
md <- read.delim(file.path(wd, "meta.tsv"), row.names = 1, check.names = FALSE, stringsAsFactors = FALSE, colClasses = "character")
md <- md[colnames(x), , drop = FALSE]
features <- rownames(x)
x <- x[rowSums(x) > 0, , drop = FALSE] # a taxon without a read in these samples has no result
dir.create(file.path(wd, "results"), showWarnings = FALSE)
say <- function(...) { cat(..., "\n", sep = ""); flush.console() }

# types: main numeric -> scaled; covariates: numeric if all values parse, else factor
# The models see scaled numbers, which fits reliably; without standardise the effects are turned into effects per unit.
per <- if (spec$main_type == "numeric" && identical(spec$standardise, FALSE)) sd(as.numeric(md[[spec$main]])) else 1
num_ok <- function(v) all(!is.na(suppressWarnings(as.numeric(v))))
for (v in c(spec$main, spec$covariates)) {
  if ((v == spec$main && spec$main_type == "numeric") || (v != spec$main && num_ok(md[[v]]))) md[[v]] <- as.numeric(scale(as.numeric(md[[v]])))
  else md[[v]] <- factor(md[[v]])
}
if (spec$main_type == "categorical") md[[spec$main]] <- relevel(md[[spec$main]], ref = spec$reference)
if (!is.null(spec$block) && nzchar(spec$block)) md[[spec$block]] <- factor(md[[spec$block]])
has_block <- !is.null(spec$block) && nzchar(spec$block)
fixed <- paste(c(spec$main, spec$covariates), collapse = " + ")
coef <- if (spec$main_type == "categorical") paste0(spec$main, spec$contrast) else spec$main
out <- function(name, df) write.table(transform(df, effect = effect / per, se = se / per), file.path(wd, "results", paste0(name, ".tsv")), sep = "\t", quote = FALSE, row.names = FALSE)
blank <- function() data.frame(feature = features, effect = NA_real_, se = NA_real_, p = NA_real_, q = NA_real_, extra = "")

for (m in spec$methods) {
  say("PROGRESS ", m, " start")
  t0 <- Sys.time()
  res <- tryCatch({
    if (m == "ancombc2") {
      suppressPackageStartupMessages({ library(ANCOMBC); library(phyloseq) })
      ps <- phyloseq(otu_table(x, taxa_are_rows = TRUE), sample_data(md))
      a <- ancombc2(data = ps, fix_formula = fixed, rand_formula = if (has_block) paste0("(1 | ", spec$block, ")") else NULL,
                    p_adj_method = "BH", prv_cut = 0, lib_cut = 0, struc_zero = FALSE, neg_lb = FALSE, alpha = spec$alpha, verbose = FALSE)$res
      r <- blank(); k <- match(r$feature, a$taxon)
      r$effect <- a[[paste0("lfc_", coef)]][k] / log(2); r$se <- a[[paste0("se_", coef)]][k] / log(2)
      r$p <- a[[paste0("p_", coef)]][k]; r$q <- a[[paste0("q_", coef)]][k]
      ss <- a[[paste0("passed_ss_", coef)]][k]
      r$extra <- ifelse(is.na(ss), "", ifelse(ss, "passed_ss", "failed_ss"))
      r
    } else if (m %in% c("maaslin3", "maaslin3_prev")) {
      suppressPackageStartupMessages(library(maaslin3))
      od <- file.path(wd, "maaslin3")
      form <- paste0("~ ", fixed, if (has_block) paste0(" + (1 | ", spec$block, ")") else "")
      ref <- if (spec$main_type == "categorical") paste0(spec$main, ",", spec$reference) else NULL
      fit <- maaslin3(input_data = as.data.frame(t(x)), input_metadata = md, output = od, formula = form, reference = ref,
                      normalization = "TSS", transform = "LOG", standardize = FALSE, plot_summary_plot = FALSE, plot_associations = FALSE,
                      save_models = FALSE, save_plots_rds = FALSE, verbosity = "ERROR", cores = 1)
      pick <- function(tab) {
        tab <- tab[tab$metadata == spec$main & (if (spec$main_type == "numeric") TRUE else tab$value == spec$contrast), ] # contrast is NULL for a number
        r <- blank(); k <- match(r$feature, tab$feature)
        r$effect <- tab$coef[k]; r$se <- tab$stderr[k]; r$p <- tab$pval_individual[k]; r$q <- tab$qval_individual[k]
        r$extra <- ifelse(is.na(tab$error[k]) | tab$error[k] == "", "", as.character(tab$error[k]))
        r
      }
      out("maaslin3_prev", pick(fit$fit_data_prevalence$results))
      pick(fit$fit_data_abundance$results)
    } else if (m == "linda") {
      suppressPackageStartupMessages(library(MicrobiomeStat))
      form <- paste0("~ ", fixed, if (has_block) paste0(" + (1 | ", spec$block, ")") else "")
      l <- linda(feature.dat = x, meta.dat = md, formula = form, feature.dat.type = "count", prev.filter = 0, mean.abund.filter = 0, alpha = spec$alpha, verbose = FALSE)$output[[coef]]
      r <- blank(); k <- match(r$feature, rownames(l))
      r$effect <- l$log2FoldChange[k]; r$se <- l$lfcSE[k]; r$p <- l$pvalue[k]; r$q <- l$padj[k]
      r
    } else if (m == "aldex2") {
      suppressPackageStartupMessages(library(ALDEx2))
      mm <- model.matrix(as.formula(paste0("~ ", fixed, if (has_block) paste0(" + ", spec$block) else "")), md)
      set.seed(11)
      g <- aldex.glm(aldex.clr(as.data.frame(x), mm, mc.samples = 128, denom = "all", verbose = FALSE), fdr.method = "BH")
      r <- blank(); k <- match(r$feature, rownames(g))
      r$effect <- g[k, paste0(coef, ":Est")]; r$se <- g[k, paste0(coef, ":SE")]; r$p <- g[k, paste0(coef, ":pval")]; r$q <- g[k, paste0(coef, ":pval.padj")]
      r
    } else stop("unknown method ", m)
  }, error = function(e) { say("ERROR ", m, " ", gsub("[\r\n]+", " ", conditionMessage(e))); NULL })
  if (!is.null(res)) { out(m, res); say("PROGRESS ", m, " done ", round(as.numeric(difftime(Sys.time(), t0, units = "secs")), 1), "s") }
}
say("FINISHED")
