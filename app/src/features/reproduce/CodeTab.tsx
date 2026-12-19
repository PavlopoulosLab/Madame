import { useState, useSyncExternalStore } from 'react';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import { RANKS } from '../../lib/core/types';
import { methodsFor, reportStore } from '../../lib/io/report';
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
  const subsetNote = '\n# Tables already reflect the selected samples. See parameters.json in the archive.';
  const permArg = blk ? 'how(nperm = 999, blocks = sample_data(ps)$' + blk + ')' : '999';
  const ancomRand = blk ? ' rand_formula = "(1 | ' + blk + ')",' : '';
  const maasFixed = 'c(' + fx.map((v) => '"' + v + '"').join(', ') + ')' + (blk ? ', random_effects = "' + blk + '"' : '');
  const lindaF = '~ ' + fxs + (blk ? ' + (1 | ' + blk + ')' : '');
  const subsetLine = dz ? 'ps  # design formula: all samples with complete metadata' : 'subset_samples(ps, ' + g + ' %in% c("' + st.groupA + '", "' + st.groupB + '"))';

  const exampleR = `# MADAME — examples for selected methods in R
# Settings: rank = ${st.rank}; prevalence >= ${st.minPrevalence}; detection > ${st.minRelAbundance}; min depth = ${st.minDepth};
#           comparison ${g}: ${st.groupB} vs ${st.groupA} (reference); FDR < ${st.alpha}
# Files: madame_counts.tsv, madame_taxonomy.tsv, madame_metadata.tsv, madame_clr.tsv (extract the analysis ZIP)
set.seed(11)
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
ait <- dist(t(as.matrix(read.delim("madame_clr.tsv", row.names = 1, check.names = FALSE))))
adonis2(bc ~ ${fxs}, data = data.frame(sample_data(ps)), permutations = ${permArg}, by = "terms")
anova(betadisper(bc, sample_data(ps)$${g}))
plot_ordination(rel, ordinate(rel, "PCoA", distance = bc), color = "${g}")

# Differential abundance with several methods, then compare
x <- otu_table(ps2); grp <- sample_data(ps2)$${g}
aldex_res <- aldex(as.data.frame(x), as.character(grp), mc.samples = 128, test = "t", effect = TRUE)
ancom_res <- ancombc2(ps2, fix_formula = "${fxs}",${ancomRand} p_adj_method = "BH", prv_cut = 0)$res
maaslin   <- Maaslin2(t(as.data.frame(x)), data.frame(sample_data(ps2)), "maaslin_out", fixed_effects = ${maasFixed},
                      reference = "${g},${st.groupA}", normalization = "TSS", transform = "LOG")
linda_res <- linda(as.data.frame(x), data.frame(sample_data(ps2)), formula = "${lindaF}", alpha = ${st.alpha})$output
wilcox_p  <- apply(as.data.frame(rel@otu_table)[, colnames(x)], 1, function(v) wilcox.test(v ~ grp)$p.value)
# Consensus: Robust Rank Aggregation over the per-method rankings
# install.packages("RobustRankAggreg"); RobustRankAggreg::aggregateRanks(list(...))
`;

  const examplePy = `# MADAME — examples for selected methods in Python (pandas, scipy, scikit-bio, statsmodels)
import numpy as np, pandas as pd
np.random.seed(11)
from scipy import stats
from skbio.diversity import alpha_diversity, beta_diversity
from skbio.stats.distance import permanova
from skbio.stats.ordination import pcoa
from statsmodels.stats.multitest import multipletests

counts = pd.read_csv("madame_counts.tsv", sep="\\t", index_col=0)      # taxa x samples (${st.rank})
meta = pd.read_csv("madame_metadata.tsv", dtype=str, keep_default_na=False, sep="\\t", index_col=0).loc[counts.columns]
rel = pd.read_csv("madame_relative_abundance.tsv", sep="\\t", index_col=0)
clr = pd.read_csv("madame_clr.tsv", sep="\\t", index_col=0)

shannon = alpha_diversity("shannon", counts.T.values.astype(int), ids=counts.columns)
print(stats.kruskal(*[shannon[meta["${g}"] == lv] for lv in meta["${g}"].unique()]))

bc = beta_diversity("braycurtis", rel.T.values, ids=counts.columns)
print(permanova(bc, meta, column="${g}", permutations=999))
ord_ = pcoa(bc)

a, b = meta["${g}"] == "${st.groupA}", meta["${g}"] == "${st.groupB}"
t = stats.ttest_ind(clr.loc[:, b], clr.loc[:, a], axis=1, equal_var=False)
w = [stats.mannwhitneyu(rel.loc[i, b], rel.loc[i, a], method="asymptotic").pvalue for i in rel.index]
def bh(values):
    values = np.asarray(values)
    valid = np.isfinite(values)
    return np.where(valid, multipletests(np.where(valid, values, 1.), method="fdr_bh")[1], np.nan)
res = pd.DataFrame({"log2FC_clr": (clr.loc[:, b].mean(1) - clr.loc[:, a].mean(1)) / np.log(2),
                    "q_clr_t": bh(t.pvalue),
                    "q_wilcoxon": bh(w)})
print(res.sort_values("q_clr_t").head(20))
`;

  // Avoid embedding arbitrary column names and labels in executable source.
  const safeFields = [g,...fx,blk].filter(Boolean).every(v => /^[A-Za-z][A-Za-z0-9._]*$/.test(v));
  const safeLabels = [st.groupA,st.groupB,st.rank].every(v => /^[a-zA-Z0-9 .,()_+:/-]+$/.test(v));
  const safeNumbers = [st.alpha,st.minDepth,st.minPrevalence,st.minRelAbundance].every(Number.isFinite);
  const scriptWarning = !safeFields || !safeLabels || !safeNumbers
    ? 'Review field names and labels before generating scripts. Use simple identifiers and plain group labels.'
    : !g || !st.groupField || !ctx.idxA.length || !ctx.idxB.length || st.groupA === st.groupB
      ? 'Choose two populated groups to generate independent-group examples.' : '';
  const fallbackR = '# Read the exact MADAME matrix. Set the study design before running tests.\nclr <- read.delim("madame_clr.tsv", row.names=1, check.names=FALSE)\n';
  const fallbackPy = '# Read the exact MADAME matrix. Set the study design before running tests.\nimport pandas as pd\nclr = pd.read_table("madame_clr.tsv", index_col=0)\n';
  const R = scriptWarning || proc.isRelative || ctx.contrast.numeric ? fallbackR : exampleR;
  const Py = scriptWarning || dz || proc.isRelative ? fallbackPy : examplePy;

  const [packing, setPacking] = useState(false);
  const [error, setError] = useState('');
  const [includeFigures, setIncludeFigures] = useState(false);
  const figures = useSyncExternalStore(reportStore.subscribe, reportStore.get);
  const mt = methodsFor(ctx.da && !dz ? ['volcano'] : [], { ds, proc, st });
  if (dz && ctx.design && ctx.da) mt.text += ' Model: ' + ctx.design.d.formula + '. Contrast: ' + ctx.design.label + '.';
  if (proc.isRelative) mt.text += ' Original read depth was unavailable. Count-dependent differential tests were excluded.';
  if (ctx.da?.length) mt.text += ' Included method identifiers: ' + Object.keys(ctx.da[0].methods).join(', ') + '.';
  const methods = `${mt.text}\n\nReferences\n${mt.refs.map((r, k) => `${k + 1}. ${r}`).join('\n')}`;

  const pack = async () => {
    setPacking(true);
    setError('');
    try {
      const {exportStudy} = await import('./archive');
      await exportStudy(ctx,{
        ...(proc.isRelative ? {} : {'madame_counts.tsv':tableTsv()}), 'madame_taxonomy.tsv':taxTsv(), 'madame_metadata.tsv':metaTsv(),
        'madame_analysis.R':R, 'madame_analysis.py':Py, 'methods.txt':methods,
        'references.txt':mt.refs.join('\n'),
        'madame_relative_abundance.tsv':toTsv(['taxon', ...proc.samples],proc.taxa.map((t,i) => [t,...proc.rel[i]])),
        'madame_clr.tsv':toTsv(['taxon', ...proc.samples],proc.taxa.map((t,i) => [t,...proc.clr[i]]))
      },includeFigures);
    } catch (e) { setError(String(e)); }
    finally { setPacking(false); }
  };
  const text = lang === 'R' ? R : lang === 'Python' ? Py : methods;
  return (
    <>
      <div className="card">
        <h2>Reproduce and export</h2>
        <p className="lede">Download a local archive with the session, processed data, settings history, diagnostics, checksums and scripts. It contains sample metadata and excluded samples. Review before sharing.</p>
        <p>{ctx.da ? 'Current differential results included.' : 'No differential results available.'} Scripts are starting points for selected analyses. Check group names, model terms and dependencies before running them.</p>
        {(scriptWarning || dz || proc.isRelative) && <p className="note">{scriptWarning} For unsupported designs or relative inputs the affected scripts only load the CLR matrix. Specify the model before testing.</p>}
        {proc.isRelative && <p className="note">The archive omits reconstructed counts. Use the relative abundance table for original proportions after filtering.</p>}
        {figures.length > 0 && <details open>
          <summary>{figures.length} figure {figures.length === 1 ? 'snapshot' : 'snapshots'}</summary>
          <label><input type="checkbox" checked={includeFigures} onChange={e => setIncludeFigures(e.target.checked)} /> Include snapshots in ZIP (may use earlier settings)</label>
          {figures.map(f => <div key={f.id}>{f.title} · {f.added} <button className="btn small" onClick={() => reportStore.remove(f.id)}>Remove</button></div>)}
        </details>}
        {includeFigures && figures.length > 0 && <p className="small">Open figures/panels.html after extraction for a printable, two-column figure sheet.</p>}
        <button className="btn primary" disabled={packing || ctx.daStatus.busy} onClick={pack}>{packing ? 'Preparing archive…' : 'Download analysis ZIP'}</button>
        {error && <p role="alert">{error}</p>}
        <div className="row">
          {!proc.isRelative && <button className="btn" onClick={() => download('madame_counts.tsv', tableTsv())}>Counts ({st.rank})</button>}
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
        <h2>REST API and integrations</h2>
        <button className="btn" onClick={() => ctx.goto('api')}>Open API explorer</button>
      </div>
    </>
  );
}
