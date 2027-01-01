// The R and Python example scripts, and the tables they read. No page code in here, so the tests can run them.
import { kindOf } from '../core/design';
import { isMissing, MISSING_WORDS, notRecorded } from '../core/missing';
import { RANKS, type Dataset, type Processed, type Settings } from '../core/types';
import type { Distance } from '../stats/diversity';
import { PERMANOVA_SEED, permutationsFor } from '../stats/permanova';
import { QUOTED_CELL, SHEET_MARK, toTsv } from './export';
import { describeProvenance } from './provenance';

export const DISTANCE_FILE = 'madame_distance_matrix.tsv';
/** The lines of a complete distance matrix, with full precision; the first cell names the distance. */
export const distanceLines = (samples: string[], D: number[][], kind: Distance) =>
  [toTsv([kind, ...samples], []), ...D.map((r, i) => `${toTsv([samples[i]], [])}\t${r.join('\t')}`)];

/** The processed tables under the names that the scripts read. */
export const scriptTables = (ds: Dataset, proc: Processed) => {
  const matrix = (m: number[][]) => () => toTsv(['taxon', ...proc.samples], proc.taxa.map((t, i) => [t, ...m[i]]));
  return {
    'madame_counts.tsv': matrix(proc.counts),
    'madame_taxonomy.tsv': () => toTsv(['taxon', ...RANKS.slice(0, RANKS.indexOf(proc.rank) + 1)], proc.taxa.map((t, i) => [t, ...proc.lineage[i]])),
    'madame_metadata.tsv': () => toTsv(['sample_id', ...ds.metaFields], proc.samples.map((s) => [s, ...ds.metaFields.map((f) => ds.metadata[s]?.[f] ?? '')])),
    'madame_relative_abundance.tsv': matrix(proc.rel),
    'madame_clr.tsv': matrix(proc.clr),
  };
};

export interface ScriptContext {
  ds: Dataset; proc: Processed; st: Settings;
  /** samples of the two compared groups */
  idxA: number[]; idxB: number[];
  contrast: { numeric: boolean };
}

// Patterns shared with the app, written as text for R and Python (a JSON string is valid in both).
const MARK = JSON.stringify(SHEET_MARK.source);
const QUOTED = JSON.stringify(QUOTED_CELL.source);
const BLANK = JSON.stringify(`^(${MISSING_WORDS})?$`);

// words of the language itself: a field with such a name would be a syntax error in R
const R_WORDS = /^(if|else|repeat|while|function|for|next|break|in|TRUE|FALSE|NULL|Inf|NaN|NA(_(integer|real|complex|character)_)?)$/;

// How each script reads a table
const readR = `# In the tables, names that a spreadsheet would run as a formula ("-80C", "+") start with an apostrophe: remove it
plain <- function(x) sub(${MARK}, "", x, perl = TRUE)
# A name with an unpaired double quote stands in quotes, as in a CSV file
unquote <- function(x) ifelse(grepl(${QUOTED}, x, perl = TRUE), gsub('""', '"', substr(x, 2, nchar(x) - 1), fixed = TRUE), x)
read_madame <- function(file, values = NA) {
  # the names in the first column stay texts, also "NA", "007" and "100000"
  columns <- count.fields(file, "\\t", quote = "", comment.char = "")[1]
  x <- read.delim(file, row.names = 1, check.names = FALSE, quote = "", na.strings = character(0), colClasses = c("character", rep(values, columns - 1)))
  x[] <- lapply(x, function(v) if (is.character(v)) plain(unquote(v)) else v)
  dimnames(x) <- lapply(dimnames(x), function(v) plain(unquote(v)))
  x
}
`;
const readPy = `# In the tables, names that a spreadsheet would run as a formula ("-80C", "+") start with an apostrophe: remove it
MARK = ${MARK}
# A name with an unpaired double quote stands in quotes, as in a CSV file
QUOTED = ${QUOTED}
def plain(name):
    return re.sub(MARK, "", name[1:-1].replace('""', '"') if re.search(QUOTED, name) else name)
def read_madame(file, **options):
    # the names in the first column stay texts, also "NA" and "007"
    x = pd.read_csv(file, sep="\\t", index_col=0, quoting=3, keep_default_na=False, converters={0: str}, **options)
    x = x.apply(lambda v: v if pd.api.types.is_numeric_dtype(v) else v.map(plain))
    return x.rename(index=plain, columns=plain)
`;

const FALLBACK_NOTE = '# Read the exact MADAME matrix. Set the study design before running tests.\n';
const fallbackR = `${FALLBACK_NOTE}${readR}clr <- read_madame("madame_clr.tsv")\n`;
const fallbackPy = `${FALLBACK_NOTE}import re\nimport pandas as pd\n${readPy}\nclr = read_madame("madame_clr.tsv")\n`;

/** Where the data came from, as a comment. Its texts come from a file or a service, so nothing in them may end the line. */
const sourceComment = ({ provenance: p, edited }: Dataset) => (p ? [`Data: ${describeProvenance(p)}${edited ? ' They were then changed in MADAME.' : ''}`, p.urls[0] && `Source: ${p.urls[0]}`, p.sha256 && `SHA-256 as retrieved: table ${p.sha256.table}, metadata ${p.sha256.metadata}`]
  .filter((l): l is string => !!l).map((l) => `# ${l.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')}\n`).join('') : '');

/** Both scripts for the current settings; they only load the CLR table where the examples do not apply. */
export function analysisScripts({ ds, proc, st, idxA, idxB, contrast }: ScriptContext): { R: string; Python: string; warning: string } {
  // design formula (fixed effects) and optional block, mirrored in every reference call
  const dz = st.design?.enabled ? st.design : null;
  const g = dz?.main || st.groupField;
  const covariates = dz ? dz.covariates.filter((c) => c !== g && c !== dz.block) : [];
  const fx = [g, ...covariates];
  const blk = dz?.block || '';

  // Avoid embedding arbitrary column names and labels in executable source.
  const safeFields = [...fx, blk].filter(Boolean).every((v) => /^[A-Za-z][A-Za-z0-9._]*$/.test(v) && !R_WORDS.test(v));
  const safeLabels = [st.groupA, st.groupB, st.rank].every((v) => /^[a-zA-Z0-9 .,()_+:/-]+$/.test(v));
  const safeNumbers = [st.alpha, st.minDepth, st.minPrevalence, st.minRelAbundance].every(Number.isFinite);
  const warning = !safeFields || !safeLabels || !safeNumbers
    ? 'Review field names and labels before generating scripts. Use simple identifiers and plain group labels.'
    : !g || !st.groupField || !idxA.length || !idxB.length || st.groupA === st.groupB
      ? 'Choose two populated groups to generate independent-group examples.' : '';
  const limited = !!warning || proc.isRelative;

  // Samples without a value stay in the exported tables, but take no part in the tests. "none" is a group, but not a
  // number or a block (as in buildDesign).
  const values = (f: string) => proc.samples.map((s) => ds.metadata[s]?.[f] ?? '');
  const numeric = covariates.filter((f) => kindOf(ds, f) === 'number');
  const noneCounts = (f: string) => f === blk || (covariates.includes(f) && kindOf(ds, f) !== 'groups');
  const needed = [...fx, blk].filter(Boolean);
  const incomplete = needed.some((f) => values(f).some(noneCounts(f) ? notRecorded : isMissing));
  const dropR = incomplete ? `
# Leave out samples without a value for ${needed.join(', ')}. The pattern holds the words MADAME reads as "no value"
has_value <- function(v, none_counts = FALSE) !is.na(v) & !(none_counts & tolower(trimws(v)) == "none") &
  !grepl(${BLANK}, trimws(v), ignore.case = TRUE, perl = TRUE)
meta <- meta[${needed.map((f) => `has_value(meta$${f}${noneCounts(f) ? ', none_counts = TRUE' : ''})`).join(' & ')}, , drop = FALSE]` : '';
  const dropPy = incomplete ? `
# Leave out samples without a value for ${g}. The pattern holds the words MADAME reads as "no value"
keep = meta.index[~meta["${g}"].str.strip().str.fullmatch(${BLANK}, case=False)]
counts, rel, clr, meta = counts[keep], rel[keep], clr[keep], meta.loc[keep]
` : '';
  const toNumbers = numeric.map((f) => `\nmeta$${f} <- as.numeric(meta$${f})`).join('');

  const fxs = fx.join(' + ');
  // sequential tests: the covariates go first, so that the variable of interest is adjusted for them
  const adonisTerms = [...covariates, g].join(' + ');
  const nperm = permutationsFor(st, dz ? 'design' : 'groups', proc.samples.length), dispersionPerms = permutationsFor(st, 'groups', proc.samples.length);
  const permArg = blk ? `how(nperm = ${nperm}, blocks = sample_data(ps)$${blk})` : `${nperm}`;
  // the distance of the Beta diversity page: its name in the scripts, and the line that makes it where it is not there yet
  const dist = st.distance ?? 'Bray–Curtis';
  const [dR, lineR, dPy, linePy] = dist === 'Bray–Curtis' ? ['bc', '', 'bc', '']
    : dist === 'Aitchison' ? ['ait', '', 'ait', 'ait = DistanceMatrix(squareform(pdist(clr.T.values)), clr.columns)\n']
    : dist === 'Jaccard' ? ['jac', 'jac <- phyloseq::distance(rel, "jaccard", binary = TRUE)\n', 'jac', 'jac = beta_diversity("jaccard", (rel.T.values > 0), ids=rel.columns)\n']
    : ['uni', `uni <- as.dist(as.matrix(read_madame("${DISTANCE_FILE}"))[sample_names(ps), sample_names(ps)])  # ${dist}, as exported by MADAME\n`,
      'uni', `uni = read_madame("${DISTANCE_FILE}")  # ${dist}, as exported by MADAME\nuni = DistanceMatrix(uni.loc[counts.columns, counts.columns].to_numpy(copy=True), counts.columns)\n`];
  const ancomRand = blk ? ` rand_formula = "(1 | ${blk})",` : '';
  const maasFixed = `c(${fx.map((v) => `"${v}"`).join(', ')})${blk ? `, random_effects = "${blk}"` : ''}`;
  const lindaF = `~ ${fxs}${blk ? ` + (1 | ${blk})` : ''}`;
  const subsetLine = dz ? 'ps  # design formula: all samples with complete metadata' : `subset_samples(ps, ${g} %in% c("${st.groupA}", "${st.groupB}"))`;

  // ALDEx2 and the Wilcoxon test take two groups and no covariates
  const [pairX, pairG, pairLines] = dz ? ['x_pair', 'grp_pair', `pair <- grp %in% c("${st.groupA}", "${st.groupB}"); x_pair <- x[, pair]; grp_pair <- droplevels(grp[pair])  # for ALDEx2 and Wilcoxon, which do not adjust\n`]
    : ['x', 'grp', ''];

  const R = `# MADAME — examples for selected methods in R
# Settings: rank = ${st.rank}; prevalence >= ${st.minPrevalence}; detection > ${st.minRelAbundance}; min depth = ${st.minDepth};
#           comparison ${g}: ${st.groupB} vs ${st.groupA} (reference); FDR < ${st.alpha}
# Files: madame_counts.tsv, madame_taxonomy.tsv, madame_metadata.tsv, madame_clr.tsv (extract the analysis ZIP)
set.seed(11)
library(phyloseq); library(vegan); library(ALDEx2); library(ANCOMBC); library(Maaslin2); library(MicrobiomeStat)

${readR}counts <- as.matrix(read_madame("madame_counts.tsv"))
tax    <- as.matrix(read_madame("madame_taxonomy.tsv", "character"))
meta   <- read_madame("madame_metadata.tsv", "character")${dropR}${toNumbers}
ps <- phyloseq(otu_table(counts, taxa_are_rows = TRUE), tax_table(tax), sample_data(meta))
# Tables already reflect the selected samples. See parameters.json in the archive.
sample_data(ps)$${g} <- relevel(factor(sample_data(ps)$${g}), ref = "${st.groupA}")
ps2 <- ${subsetLine}
ps2 <- prune_taxa(taxa_sums(ps2) > 0, ps2) # taxa without a read in these samples are not tested

# Alpha diversity
alpha <- estimate_richness(ps, measures = c("Observed", "Shannon", "Simpson", "Chao1"))
kruskal.test(alpha$Shannon ~ sample_data(ps)$${g})

# Beta diversity: Bray–Curtis and Aitchison, PCoA, PERMANOVA
rel <- transform_sample_counts(ps, function(x) x / sum(x))
bc  <- phyloseq::distance(rel, "bray")
ait <- dist(t(as.matrix(read_madame("madame_clr.tsv"))[, sample_names(ps)]))
${lineR}# MADAME draws its permutations with its own generator (seed ${PERMANOVA_SEED}). F and R2 are the same here; a p-value differs by the chance of the draws
adonis2(${dR} ~ ${adonisTerms}, data = data.frame(sample_data(ps)), permutations = ${permArg}, by = "terms")
permutest(betadisper(${dR}, sample_data(ps)$${g}, type = "centroid"), permutations = ${dispersionPerms})
plot_ordination(rel, ordinate(rel, "PCoA", distance = ${dR}), color = "${g}")

# Differential abundance with several methods, then compare
x <- otu_table(ps2); grp <- sample_data(ps2)$${g}
${pairLines}# ALDEx2 compares the conditions in alphabetical order, so they are numbered: 1 = the reference
aldex_res <- aldex(as.data.frame(${pairX}), as.character(as.integer(${pairG})), mc.samples = 128, test = "t", effect = TRUE)
ancom_res <- ancombc2(ps2, fix_formula = "${fxs}",${ancomRand} p_adj_method = "BH", prv_cut = 0)$res
maaslin   <- Maaslin2(t(as.data.frame(x)), data.frame(sample_data(ps2)), "maaslin_out", fixed_effects = ${maasFixed},
                      reference = "${g},${st.groupA}", normalization = "TSS", transform = "LOG")
linda_res <- linda(as.data.frame(x), data.frame(sample_data(ps2)), formula = "${lindaF}", alpha = ${st.alpha})$output
wilcox_p  <- apply(as.data.frame(rel@otu_table)[, colnames(${pairX})], 1, function(v) wilcox.test(v ~ ${pairG}, exact = FALSE)$p.value) # normal approximation, as MADAME
# Consensus: Robust Rank Aggregation over the per-method rankings
# install.packages("RobustRankAggreg"); RobustRankAggreg::aggregateRanks(list(...))
`;

  const Python = `# MADAME — examples for selected methods in Python (pandas, scipy, scikit-bio, statsmodels)
import re
import numpy as np, pandas as pd
np.random.seed(11)
from scipy import stats
from scipy.spatial.distance import pdist, squareform
from skbio.diversity import alpha_diversity, beta_diversity
from skbio.stats.distance import DistanceMatrix, permanova
from skbio.stats.ordination import pcoa
from statsmodels.stats.multitest import multipletests

${readPy}
counts = read_madame("madame_counts.tsv")      # taxa x samples (${st.rank})
meta = read_madame("madame_metadata.tsv", dtype=str).loc[counts.columns]
rel = read_madame("madame_relative_abundance.tsv")
clr = read_madame("madame_clr.tsv")
${dropPy}
shannon = alpha_diversity("shannon", counts.T.values.astype(int), ids=counts.columns)
print(stats.kruskal(*[shannon[meta["${g}"] == lv] for lv in meta["${g}"].unique()]))

bc = beta_diversity("braycurtis", rel.T.values, ids=counts.columns)
${linePy}# MADAME draws its permutations with its own generator (seed ${PERMANOVA_SEED}), so a p-value differs by the chance of the draws
print(permanova(${dPy}, meta, column="${g}", permutations=${nperm}))
ord_ = pcoa(${dPy})

a, b = meta["${g}"] == "${st.groupA}", meta["${g}"] == "${st.groupB}"
seen = rel.loc[:, a | b].sum(axis=1) > 0  # taxa without a read in these samples are not tested
clr, rel = clr[seen] - clr[seen].mean(), rel[seen]
t = stats.ttest_ind(clr.loc[:, b], clr.loc[:, a], axis=1, equal_var=False)
w = [stats.mannwhitneyu(rel.loc[i, b], rel.loc[i, a], method="asymptotic").pvalue for i in rel.index]
def bh(values):
    values = np.asarray(values)
    valid = np.isfinite(values)
    return np.where(valid, multipletests(np.where(valid, values, 1.), method="fdr_bh")[1], np.nan)
res = pd.DataFrame({"log2FC_clr": (clr.loc[:, b].mean(axis=1) - clr.loc[:, a].mean(axis=1)) / np.log(2),
                    "q_clr_t": bh(t.pvalue),
                    "q_wilcoxon": bh(w)})
print(res.sort_values("q_clr_t").head(20))
`;
  const from = sourceComment(ds);
  return { R: from + (limited || contrast.numeric ? fallbackR : R), Python: from + (limited || dz ? fallbackPy : Python), warning };
}
