// STORMS reporting checklist (Strengthening The Organization and Reporting of Microbiome Studies; Mirzayi et al. 2021,
// Nat Med). Items MADAME knows are filled from the data and settings; the others (study design, sampling, laboratory
// work) are typed in and remembered for this dataset. Export as Markdown or TSV for the supplement.
import { checklistKey } from '../../lib/io/checklistKeys';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { detectMarker } from '../../lib/core/marker';
import { describeAbsolute } from '../../lib/core/absolute';
import { describeFilters } from '../../lib/core/subset';
import { isMissing } from '../../lib/core/missing';
import { rankLabel } from '../../lib/core/process';
import { MEASURES, asMeasured, type Dataset } from '../../lib/core/types';
import { requiredVotes } from '../../lib/methods/da';
import { detectLongitudinal } from '../../lib/methods/longitudinal';
import { PERMANOVA_SEED, permutationsFor } from '../../lib/stats/permanova';
import { download, toTsv } from '../../lib/io/export';
import { About } from '../../ui';
import { rowsName } from '../compare/wording';

interface Item { section: string; id: string; item: string; auto?: string; hint?: string }

// detectMarker only reads kingdom shares, so a bacteria-dominated shotgun profile also comes out as '16S'. The
// sequencing approach is only stated when something else says the table is an amplicon table.
function looksAmplicon(ds: Dataset): boolean {
  const text = [ds.name, ds.source, ...ds.notes].join(' ');
  if (/metaphlan|kraken|bracken|motus|shotgun|metagenom|humann|hitchip|coverm/i.test(text)) return false;
  if (ds.sequences || ds.taxConfidence) return true;
  if (/\b(16S|18S|ITS[12]?)\b/.test(text) || /qiime|dada2|deblur|amplicon|mothur|usearch|vsearch|\bASVs?\b|\bOTUs?\b|silva|unite|greengenes|\bpr2\b/i.test(text)) return true;
  // QIIME 2 names ASVs by the MD5 of the sequence, DADA2 by the sequence; UNITE species hypotheses (SH…FU)
  const ids = ds.features.slice(0, 50);
  return ids.length > 0 && ids.filter((f) => /^[0-9a-f]{32}$/i.test(f) || /^[ACGTN]{50,}$/i.test(f) || /^(asv|otu|zotu)[_\-.]?\d+$/i.test(f) || /SH\d{6,}\.\d+FU/i.test(f)).length > ids.length / 2;
}

// control samples: only fields named like a sample type / control column, and values that name a control
const CONTROL_FIELD = /type|control|blank|description/i;
// control-like tokens anywhere in the value (underscores and camelCase count as separators: 'extraction_blank',
// 'PCR_blank', 'NTC_1', 'mock_community', 'ZymoMock'), but not a bare 'negative' (a test result) or a mock treatment
const CONTROL_VALUE = /blank|(^|[^a-z])ntc([^a-z]|$)|mock(?![-_ ]?(infect|treat|inocul|vaccin))|negative[_ -]?(control|ctrl)|neg[_ -]?(control|ctrl)|kit[_ -]?(control|blank)|water[_ -]?control/i;

function buildItems(ctx: Ctx): Item[] {
  const { ds, dsAll, st, proc, levels, groups, div } = ctx;
  const detected = detectMarker(dsAll);
  const marker = detected !== 'unknown' && looksAmplicon(dsAll) ? detected : 'unknown';
  const kind = dsAll.kind === 'functions' ? 'functional profiles (pathways / gene families)' : dsAll.kind === 'virome' ? 'viral OTUs (virome)' : dsAll.mags ? 'metagenome-assembled genomes' : marker !== 'unknown' ? `${marker} amplicon sequencing` : 'taxonomic profiles (sequencing approach, amplicon or shotgun: to add)';
  const groupSizes = st.groupField ? levels.map((l) => `${isMissing(l) ? 'without a value' : l} (n=${groups.get(l)?.length ?? 0})`).join(', ') : '';
  const isCtl = (s: string, f: string) => CONTROL_VALUE.test((dsAll.metadata[s]?.[f] ?? '').trim());
  const ctlFields = dsAll.metaFields.filter((f) => CONTROL_FIELD.test(f) && dsAll.samples.some((s) => isCtl(s, f)));
  const blanks = dsAll.samples.filter((s) => ctlFields.some((f) => isCtl(s, f))).length;
  const { subject, time } = detectLongitudinal(dsAll); // only when subjects do repeat: a field such as treatment_time says nothing about it
  const sampleFilters = [!proc.isRelative && (st.minDepth ? `Samples with fewer than ${st.minDepth} reads removed` : 'Samples without reads removed'), describeFilters(st)].filter(Boolean).join('; ');
  // the same choice as processDataset: a scale that the values do not allow falls back to relative abundance
  const scale = st.normalisation === 'absolute' && st.absolute ? describeAbsolute(st.absolute) : st.normalisation === 'clr' ? 'centred log-ratio' : st.normalisation === 'rarefy' && !proc.isRelative ? 'rarefied to even depth'
    : st.normalisation === 'none' && (!proc.isRelative || asMeasured(proc)) ? (proc.isRelative ? `${MEASURES[proc.measure].plural} as measured` : 'raw counts') : 'relative abundance';
  return [
    { section: 'Abstract', id: '1.1', item: 'Study design, body site / environment, sequencing approach', auto: `${kind}; ${dsAll.samples.length} samples`, hint: 'e.g. cross-sectional case–control study of stool, 16S V4 sequencing' },
    { section: 'Introduction', id: '2.1', item: 'Background and hypothesis', hint: 'What question the microbiome data answer' },
    { section: 'Methods: participants', id: '3.1', item: 'Study design (cross-sectional, longitudinal, intervention…)', auto: subject && time ? `Repeated samples per subject present (subject: ${subject}, time: ${time})` : undefined },
    { section: 'Methods: participants', id: '3.2', item: 'Eligibility, recruitment, antibiotic and medication exclusions', hint: 'Antibiotics within N months, medication, diet…' },
    { section: 'Methods: participants', id: '3.3', item: 'Groups compared and their sizes', auto: st.design?.enabled && ctx.design ? `Design formula ${ctx.design.d.formula}; ${ctx.design.d.samples.length} samples` : groupSizes ? `${st.groupField}: ${groupSizes}` : undefined },
    { section: 'Methods: participants', id: '3.4', item: 'Confounders recorded and how they were handled', auto: st.design?.enabled && st.design.covariates.length ? `Adjusted for ${st.design.covariates.join(', ')}${st.design.block ? `; blocking on ${st.design.block}` : ''}` : `Metadata available: ${dsAll.metaFields.slice(0, 12).join(', ')}${dsAll.metaFields.length > 12 ? '…' : ''}` },
    { section: 'Methods: laboratory', id: '4.1', item: 'Specimen collection, storage and transport', hint: 'Collection kit, preservative, freezing, time to freezer' },
    { section: 'Methods: laboratory', id: '4.2', item: 'DNA extraction method and kit', hint: 'e.g. QIAamp PowerFecal Pro, bead beating' },
    { section: 'Methods: laboratory', id: '4.3', item: 'Amplified region and primers, or library preparation (shotgun)', auto: marker === '16S' ? '16S rRNA gene (region and primers: to add)' : marker === 'ITS' ? 'ITS region (primers: to add)' : marker === '18S' ? '18S rRNA gene (region and primers: to add)' : undefined },
    { section: 'Methods: laboratory', id: '4.4', item: 'Sequencing platform, run and read length', hint: 'e.g. Illumina MiSeq 2×250 bp' },
    { section: 'Methods: laboratory', id: '4.5', item: 'Negative and positive controls (blanks, mock communities)', auto: blanks ? `${blanks} control samples (blank / negative / mock) found in the metadata (${ctlFields.join(', ')})${st.removedFeatures?.length ? `; ${st.removedFeatures.length} contaminant features removed (decontam-style, MADAME)` : ''}` : 'No blank or mock samples recognised in the metadata' },
    { section: 'Methods: laboratory', id: '4.6', item: 'Batch effects (runs, extraction batches) and correction', auto: dsAll.batchCorrection ? `Batch correction on “${dsAll.batchCorrection.field}” (MMUPHin-style), protecting ${dsAll.batchCorrection.covariates.join(', ') || 'no variables'}` : undefined },
    { section: 'Methods: bioinformatics', id: '5.1', item: 'Processing pipeline, versions and parameters (denoising/clustering, profiling)', auto: `Input: ${dsAll.source}${dsAll.notes[0] ? ` (${dsAll.notes[0].replace(/[.;]\s*$/, '')})` : ''}`, hint: 'e.g. QIIME 2 2024.10 with DADA2; MetaPhlAn 4.1' },
    { section: 'Methods: bioinformatics', id: '5.2', item: 'Reference database for taxonomy and its version', hint: 'e.g. SILVA 138.1, GTDB r220, UNITE 10' },
    { section: 'Methods: bioinformatics', id: '5.3', item: 'Filtering of samples and features', auto: `${sampleFilters ? `${sampleFilters}; taxa` : 'Taxa'} detected in fewer than ${Math.round(st.minPrevalence * 100)}% of samples removed (detection > ${st.minRelAbundance})${proc.filtered?.lowCount !== undefined ? `; taxa kept only if they had at least ${st.minCount} reads in at least ${Math.round((st.minCountPrev ?? 0.2) * 100)}% of samples (${proc.filtered.lowCount} removed)` : ''}${proc.filtered?.lowVariance ? `; the ${Math.round((st.varDrop ?? 0) * 100)}% least variable taxa by ${st.varFilter?.toUpperCase()} removed (${proc.filtered.lowVariance} taxa)` : ''}; ${proc.taxa.length} ${rowsName(ds, proc)} in ${proc.samples.length} samples analysed` },
    { section: 'Methods: bioinformatics', id: '5.4', item: 'Taxonomic level analysed and normalisation', auto: `${proc.unranked ? 'Features as supplied (no taxonomy)' : `${rankLabel(ds, proc)} level`}; ${scale} for composition; CLR for compositional statistics` },
    { section: 'Methods: statistics', id: '6.1', item: 'Diversity metrics and tests', auto: `Alpha diversity (Shannon, Simpson, observed${proc.isRelative ? '' : ', Chao1'}${div.phylo ? ', Faith PD' : ''}) with Kruskal–Wallis / Wilcoxon; beta diversity (${st.distance ?? 'Bray–Curtis'}) with PERMANOVA (${permutationsFor(st, st.design?.enabled ? 'design' : 'groups', proc.samples.length)} permutations, seed ${PERMANOVA_SEED}), in MADAME` },
    { section: 'Methods: statistics', id: '6.2', item: 'Differential abundance methods and multiple-testing correction', auto: ctx.methods.length > 1
      ? `${ctx.methods.map((m) => m.name).join(', ')}; exploratory agreement requires at least ${requiredVotes(ctx.methods.length)} of ${ctx.methods.length} methods in the same direction at per-method adjusted P < ${st.alpha}, more than in the opposite direction, and a median effect in that direction`
      : `${ctx.methods.map((m) => m.name).join(', ')}; adjusted P < ${st.alpha}` },
    { section: 'Methods: statistics', id: '6.3', item: 'Handling of repeated measures / non-independence', auto: st.design?.block ? `Blocking factor ${st.design.block} in the design formula` : undefined, hint: 'Subject as block or random effect, or one sample per subject' },
    { section: 'Methods: statistics', id: '6.4', item: 'Sample size justification / power', hint: 'The Power and sample size page estimates the power' },
    { section: 'Results', id: '7.1', item: 'Number of samples and reads after each filtering step', auto: `${dsAll.samples.length} samples loaded, ${ds.samples.length} after sample filters, ${proc.samples.length} after the depth cut-off; ${dsAll.features.length} features → ${proc.taxa.length} taxa` },
    { section: 'Results', id: '7.2', item: 'Effect sizes with confidence intervals, not only p-values', hint: 'Fold changes and intervals are in the differential-abundance table (TSV)' },
    { section: 'Discussion', id: '8.1', item: 'Limitations (compositionality, confounding, causality)', hint: 'Relative data; observational design; database coverage' },
    { section: 'Reproducibility', id: '9.1', item: 'Raw data deposition (accessions)', hint: 'e.g. ENA PRJEB…, SRA PRJNA…' },
    { section: 'Reproducibility', id: '9.2', item: 'Processed data and analysis code', auto: 'MADAME session file, R / Python scripts and methods text (Report & export › Methods & exports)' },
  ];
}

export default function Storms({ ctx }: { ctx: Ctx }) {
  const items = useMemo(() => buildItems(ctx), [ctx]);
  // name plus a fingerprint, so two studies uploaded under the same file name do not share notes
  const { dsAll } = ctx;
  const key = useMemo(() => {
    return checklistKey(`${dsAll.name}|${dsAll.samples.length}x${dsAll.features.length}|${dsAll.samples.slice(0, 3).join(',')}`);
  }, [dsAll]);
  const [notes, setNotes] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; } });
  useEffect(() => { try { setNotes(JSON.parse(localStorage.getItem(key) || '{}')); } catch { setNotes({}); } }, [key]);
  const put = (id: string, v: string) => { const n = { ...notes, [id]: v }; setNotes(n); try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* private mode */ } };
  const text = (it: Item) => [it.auto, notes[it.id]].filter(Boolean).join('. ');
  const done = items.filter((it) => text(it)).length;
  const md = () => ['# STORMS checklist', '', `Dataset: ${ctx.dsAll.name}`, '', '| Section | Item | Reported |', '|---|---|---|', ...items.map((it) => `| ${it.section} | ${it.id} ${it.item} | ${text(it).replace(/\|/g, '/') || '—'} |`)].join('\n');
  const sections = [...new Set(items.map((it) => it.section))];
  return (
    <section className="card">
      <h2>{done} of {items.length} items are filled in</h2>
      <p className="lede">MADAME fills in what it knows from your data and settings. Add the study design and the laboratory work, then download the checklist for your supplement.</p>
      <div className="fields">
        <button className="btn primary" onClick={() => download('STORMS_checklist.md', md(), 'text/markdown')}>Download checklist (Markdown)</button>
        <button className="btn" onClick={() => download('STORMS_checklist.tsv', toTsv(['section', 'item', 'from MADAME', 'your notes'], items.map((it) => [it.section, `${it.id} ${it.item}`, it.auto ?? '', notes[it.id] ?? ''])))}>Download as TSV</button>
      </div>
      <div style={{ overflowX: 'auto' }}><table className="data storms" data-nosort style={{ minWidth: 760 }}>
        <colgroup><col width="33%" /><col width="35%" /><col /></colgroup>
        <thead><tr><th>Item</th><th>From MADAME</th><th>Your notes</th></tr></thead>
        <tbody>{sections.map((section) => <Fragment key={section}>
          <tr><th colSpan={3} scope="rowgroup">{section}</th></tr>
          {items.filter((it) => it.section === section).map((it) => (
            <tr key={it.id}>
              <td>{it.id} {it.item}</td>
              <td>{it.auto ?? <span className="muted">Not known</span>}</td>
              <td><textarea className="input" rows={2} value={notes[it.id] ?? ''} placeholder={it.hint ?? ''} onChange={(e) => put(it.id, e.target.value.replace(/\n/g, ' '))} aria-label={`Notes for ${it.item}`} /></td>
            </tr>
          ))}
        </Fragment>)}</tbody>
      </table></div>
      <About title="About this checklist"><p>STORMS (Strengthening The Organization and Reporting of Microbiome Studies, Mirzayi et al. 2021) lists what a microbiome paper should report. Your notes are kept in this browser for this dataset.</p></About>
    </section>
  );
}
