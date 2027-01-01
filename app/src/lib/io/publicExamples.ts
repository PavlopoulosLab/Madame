// Real public datasets bundled with MADAME (app/public/examples, built by examples/build_examples.R from data shipped
// with R packages). Loaded on demand from this origin.
import type { Dataset } from '../core/types';

export interface PublicExample { id: string; title: string; study: string; type: string; size: string; goodFor: string; open: string }
export const PUBLIC_EXAMPLES: PublicExample[] = [
  { id: 'globalpatterns', title: 'GlobalPatterns', study: 'Caporaso et al. 2011, PNAS', type: '16S OTUs + phylogeny', size: '26 samples, 9 environments, 1,500 OTUs', goodFor: 'Diversity, UniFrac and Faith’s PD with a real tree, ordination, iTOL export', open: 'beta' },
  { id: 'smokers', title: 'Smokers’ throat', study: 'Charlson et al. 2010, PLoS One', type: '16S OTU read counts', size: '73 people, one sample each, 460 OTUs', goodFor: 'Differential abundance with all four methods, two independent groups', open: 'differential' },
  { id: 'dietswap', title: 'Diet swap', study: 'O’Keefe et al. 2015, Nat Commun', type: 'HITChip microarray signals of genera, repeated sampling', size: '222 samples, 38 subjects, up to 6 time points', goodFor: 'Longitudinal views, design formulas with subject as block, nationality and diet effects', open: 'longitudinal' },
  { id: 'americangut', title: 'American Gut', study: 'McDonald et al. 2018, mSystems (SpiecEasi subset)', type: '16S OTUs', size: '296 stool samples, 138 OTUs', goodFor: 'SparCC networks, community types', open: 'network' },
  { id: 'crc_zeller', title: 'Colorectal cancer (France)', study: 'Zeller et al. 2014, Mol Syst Biol', type: 'Shotgun, mOTU species', size: '141 metagenomes, 368 species', goodFor: 'Machine learning (SIAMCAT-style), differential abundance, BugSigDB enrichment', open: 'ml' },
  { id: 'crc_multistudy', title: 'Colorectal cancer, 5 cohorts', study: 'curatedMetagenomicData (Pasolli et al. 2017), via MMUPHin', type: 'Shotgun, MetaPhlAn2 species', size: '551 metagenomes, 5 studies, 232 species', goodFor: 'Batch correction (batch = study), meta-analysis, cross-study ML', open: 'batch' },
  { id: 'hmp2_ibd', title: 'Inflammatory bowel disease', study: 'Lloyd-Price et al. 2019, Nature (HMP2)', type: 'Shotgun, MetaPhlAn species', size: '1,527 metagenomes of 120 people, 151 species', goodFor: 'Repeated samples over a year, design formulas with subject as block, antibiotics and dysbiosis', open: 'longitudinal' },
  { id: 'twins', title: 'Lean and obese twins', study: 'Turnbaugh et al. 2009, Nature', type: '16S genera', size: '278 samples, 130 genera', goodFor: 'Community types (Dirichlet-multinomial mixtures)', open: 'types' },
  { id: 'hiv_msm', title: 'HIV and sexual practice', study: 'Noguera-Julian et al. 2016, EBioMedicine', type: '16S read counts of genera', size: '155 people, 60 genera', goodFor: 'Confounding: sexual practice goes along with HIV status, so compare with and without it', open: 'differential' },
];

export async function loadPublicExample(id: string): Promise<Dataset> {
  if (!PUBLIC_EXAMPLES.some((e) => e.id === id)) throw new Error(`Unknown example "${id}".`);
  const r = await fetch(`./examples/${id}.json`);
  if (!r.ok) throw new Error(`Could not load the ${id} example (${r.status}).`);
  const d = (await r.json()) as Dataset;
  if (!Array.isArray(d.samples) || !Array.isArray(d.features) || !Array.isArray(d.counts)) throw new Error('Malformed example file.');
  // tolerate single-element arrays written as scalars
  const arr = <T,>(v: T | T[] | undefined): T[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
  // stage "-1" marks the controls, who have no tumour: a missing value, not a level
  if (id === 'crc_zeller') for (const m of Object.values(d.metadata)) if (m.AJCC_stage === '-1') m.AJCC_stage = '';
  return { ...d, metaFields: arr(d.metaFields), notes: arr(d.notes), samples: arr(d.samples), features: arr(d.features), ref: { kind: 'public', id } };
}
