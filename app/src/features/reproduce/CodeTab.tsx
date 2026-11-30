import { useState } from 'react';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import { RANKS } from '../../lib/core/types';
import { describeFilters, filtersToR } from '../../lib/core/subset';
import { Seg } from '../../ui';

export default function CodeTab({ ctx }: { ctx: Ctx }) {
  const { proc, st, ds } = ctx;
  const [lang, setLang] = useState<'R' | 'Python' | 'Methods'>('R');
  const rankIdx = RANKS.indexOf(st.rank);
  const tableTsv = () => toTsv(['taxon', ...proc.samples], proc.taxa.map((t, i) => [t, ...proc.counts[i]]));
  const taxTsv = () => toTsv(['taxon', ...RANKS.slice(0, rankIdx + 1)], proc.taxa.map((t, i) => [t, ...proc.lineage[i]]));
  const metaTsv = () => toTsv(['sample_id', ...ds.metaFields], proc.samples.map((s) => [s, ...ds.metaFields.map((f) => ds.metadata[s]?.[f] ?? '')]));
  const g = st.groupField || 'group';
  // design formula (fixed effects) and optional block, mirrored in every reference call
  const dz = st.design?.enabled ? st.design : null;
  const mainV = dz ? dz.main || g : g;
  const fx = dz ? [mainV, ...dz.covariates.filter((c) => c !== mainV && c !== dz.block)] : [g];
  const blk = dz?.block || '';
  const fxs = fx.join(' + ');
  const subsetLines = filtersToR(st);
  const subsetNote = subsetLines.length ? '\n# Samples were subset in MADAME (' + describeFilters(st) + '); the exported tables already contain only those samples.\n# To start from the full data instead, run:\n' + subsetLines.map((l) => '# ' + l).join('\n') : '';
  const permArg = blk ? 'how(nperm = 999, blocks = sample_data(ps)$' + blk + ')' : '999';
  const ancomRand = blk ? ' rand_formula = "(1 | ' + blk + ')",' : '';
  const maasFixed = 'c(' + fx.map((v) => '"' + v + '"').join(', ') + ')' + (blk ? ', random_effects = "' + blk + '"' : '');
  const lindaF = '~ ' + fxs + (blk ? ' + (1 | ' + blk + ')' : '');
  const subsetLine = dz ? 'ps  # design formula: all samples with complete metadata' : 'subset_samples(ps, ' + g + ' %in% c("' + st.groupA + '", "' + st.groupB + '"))';

  const R = `# MADAME — reproduce this analysis in R
# Settings: rank = ${st.rank}; prevalence >= ${st.minPrevalence}; detection > ${st.minRelAbundance}; min depth = ${st.minDepth};
#           comparison ${g}: ${st.groupB} vs ${st.groupA} (reference); FDR < ${st.alpha}
# Files: madame_counts.tsv, madame_taxonomy.tsv, madame_metadata.tsv (Code tab → downloads)
library(phyloseq); library(vegan); library(ALDEx2); library(ANCOMBC); library(Maaslin2); library(MicrobiomeStat)

counts <- as.matrix(read.delim("madame_counts.tsv", row.names = 1, check.names = FALSE))
tax    <- as.matrix(read.delim("madame_taxonomy.tsv", row.names = 1, check.names = FALSE))
meta   <- read.delim("madame_metadata.tsv", row.names = 1, check.names = FALSE)
ps <- phyloseq(otu_table(counts, taxa_are_rows = TRUE), tax_table(tax), sample_data(meta))${subsetNote}
sample_data(ps)$${g} <- relevel(factor(sample_data(ps)$${g}), ref = "${st.groupA}")
ps2 <- ${subsetLine}

# Alpha diversity
alpha <- estimate_richness(ps, measures = c("Observed", "Shannon", "Simpson", "Chao1"))
kruskal.test(alpha$Shannon ~ sample_data(ps)$${g})

# Beta diversity: Bray–Curtis and Aitchison, PCoA, PERMANOVA
rel <- transform_sample_counts(ps, function(x) x / sum(x))
bc  <- phyloseq::distance(rel, "bray")
ait <- dist(t(apply(counts + 0.5, 2, function(x) log(x) - mean(log(x)))))
adonis2(bc ~ ${fxs}, data = data.frame(sample_data(ps)), permutations = ${permArg}, by = "terms")
anova(betadisper(bc, sample_data(ps)$${g}))
plot_ordination(rel, ordinate(rel, "PCoA", distance = bc), color = "${g}")

# Differential abundance with several methods, then compare
x <- otu_table(ps2); grp <- sample_data(ps2)$${g}
aldex_res <- aldex(as.data.frame(x), as.character(grp), mc.samples = 128, test = "t", effect = TRUE)
ancom_res <- ancombc2(ps2, fix_formula = "${fxs}",${ancomRand} p_adj_method = "BH", prv_cut = ${st.minPrevalence})$res
maaslin   <- Maaslin2(t(as.data.frame(x)), data.frame(sample_data(ps2)), "maaslin_out", fixed_effects = ${maasFixed},
                      reference = "${g},${st.groupA}", normalization = "TSS", transform = "LOG")
linda_res <- linda(as.data.frame(x), data.frame(sample_data(ps2)), formula = "${lindaF}", alpha = ${st.alpha})$output
wilcox_p  <- apply(as.data.frame(rel@otu_table)[, colnames(x)], 1, function(v) wilcox.test(v ~ grp)$p.value)
# Consensus: Robust Rank Aggregation over the per-method rankings
# install.packages("RobustRankAggreg"); RobustRankAggreg::aggregateRanks(list(...))
`;

  const Py = `# MADAME — reproduce this analysis in Python (pandas, scipy, scikit-bio, statsmodels)
import numpy as np, pandas as pd
from scipy import stats
from skbio.diversity import alpha_diversity, beta_diversity
from skbio.stats.distance import permanova
from skbio.stats.ordination import pcoa
from statsmodels.stats.multitest import multipletests

counts = pd.read_csv("madame_counts.tsv", sep="\\t", index_col=0)      # taxa x samples (${st.rank})
meta = pd.read_csv("madame_metadata.tsv", sep="\\t", index_col=0).loc[counts.columns]
rel = counts / counts.sum()
clr = np.log(counts + 0.5); clr = clr - clr.mean()

shannon = alpha_diversity("shannon", counts.T.values.astype(int), ids=counts.columns)
print(stats.kruskal(*[shannon[meta["${g}"] == lv] for lv in meta["${g}"].unique()]))

bc = beta_diversity("braycurtis", rel.T.values, ids=counts.columns)
print(permanova(bc, meta, column="${g}", permutations=999))
ord_ = pcoa(bc)

a, b = meta["${g}"] == "${st.groupA}", meta["${g}"] == "${st.groupB}"
t = stats.ttest_ind(clr.loc[:, b], clr.loc[:, a], axis=1, equal_var=False)
w = [stats.mannwhitneyu(rel.loc[i, b], rel.loc[i, a]).pvalue for i in rel.index]
res = pd.DataFrame({"log2FC_clr": (clr.loc[:, b].mean(1) - clr.loc[:, a].mean(1)) / np.log(2),
                    "q_clr_t": multipletests(t.pvalue, method="fdr_bh")[1],
                    "q_wilcoxon": multipletests(w, method="fdr_bh")[1]})
print(res.sort_values("q_clr_t").head(20))
`;

  const methods = `Microbiome data were analysed with MADAME (prototype v0.1). Features were collapsed to ${st.rank.toLowerCase()} level and taxa detected (relative abundance > ${st.minRelAbundance}) in fewer than ${Math.round(st.minPrevalence * 100)}% of samples were removed${ds.isRelative ? '' : `, as were samples with fewer than ${st.minDepth} reads`}, leaving ${proc.taxa.length} taxa in ${proc.samples.length} samples. Alpha diversity (observed richness, Shannon, Simpson${ds.isRelative ? '' : ', Chao1'}, Pielou) was compared with Kruskal–Wallis and Wilcoxon rank-sum tests. Beta diversity was assessed with Bray–Curtis, Jaccard and Aitchison (Euclidean distance of centred log-ratio-transformed counts, pseudocount 0.5) distances, visualised by principal coordinates analysis and tested with PERMANOVA (999 permutations). Differential abundance between ${st.groupB} and ${st.groupA} (reference) was tested with four approaches: Welch's t-test on CLR-transformed counts, Wilcoxon rank-sum test on relative abundances, an ALDEx2-like procedure (64 Monte-Carlo Dirichlet instances, expected Welch p-values) and a LinDA-like bias-corrected CLR test. P-values were adjusted per method with the Benjamini–Hochberg procedure; taxa called at FDR < ${st.alpha} in the same direction by at least half of the methods were reported as consensus hits, and per-method rankings were combined with Robust Rank Aggregation.`;

  const text = lang === 'R' ? R : lang === 'Python' ? Py : methods;
  return (
    <>
      <div className="card">
        <h2>Reproduce and export</h2>
        <p className="lede">Every number here can be recomputed with standard packages. Download the processed tables (after your filters), then run the script.</p>
        <div className="row">
          <button className="btn" onClick={() => download('madame_counts.tsv', tableTsv())}>Counts ({st.rank})</button>
          <button className="btn" onClick={() => download('madame_taxonomy.tsv', taxTsv())}>Taxonomy</button>
          <button className="btn" onClick={() => download('madame_metadata.tsv', metaTsv())}>Metadata</button>
          <button className="btn" onClick={() => download('madame_relative_abundance.tsv', toTsv(['taxon', ...proc.samples], proc.taxa.map((t, i) => [t, ...proc.rel[i]])))}>Relative abundance</button>
          <button className="btn" onClick={() => download('madame_clr.tsv', toTsv(['taxon', ...proc.samples], proc.taxa.map((t, i) => [t, ...proc.clr[i]])))}>CLR</button>
        </div>
      </div>
      <div className="card">
        <div className="figure-head">
          <h2>{lang === 'Methods' ? 'Methods paragraph' : `${lang} script`}</h2>
          <div className="figure-tools">
            <Seg value={lang} options={['R', 'Python', 'Methods'] as const} onChange={setLang} />
            <button className="btn small" onClick={() => navigator.clipboard?.writeText(text)}>Copy</button>
            <button className="btn small" onClick={() => download(lang === 'R' ? 'madame_analysis.R' : lang === 'Python' ? 'madame_analysis.py' : 'madame_methods.txt', text)}>Download</button>
          </div>
        </div>
        <pre style={{ background: 'var(--panel-2)', padding: 14, borderRadius: 10, overflow: 'auto', whiteSpace: lang === 'Methods' ? 'pre-wrap' : 'pre', maxHeight: 560, margin: 0 }}>{text}</pre>
      </div>
      <div className="card">
        <h2>REST API and integrations <span className="pill">coming next</span></h2>
        <p className="small muted" style={{ margin: 0 }}>Planned: a REST API that takes a table and returns the consensus results; exports to TreeSummarizedExperiment, AnnData, Krona HTML and iTOL; bridges to Flame (host genes and KO lists) and NORMA / Arena3D (co-occurrence networks).</p>
      </div>
    </>
  );
}
