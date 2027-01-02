// The simulated datasets, each built to demonstrate one part of MADAME. No React here: shared links open them too.
import type { TabId } from '../../app/navigation';
import type { Incoming } from '../../app/workspace/types';
import { exampleDataset } from '../../data/example';
import { functionsDataset } from '../../data/functions';
import { lowBiomassDataset } from '../../data/lowbiomass';
import { magsExample } from '../../data/mags';
import { multiOmicsExample } from '../../data/multiomics';
import { timecourseDataset } from '../../data/timecourse';
import { viromeExample } from '../../data/virome';
import { absoluteExample } from '../../lib/core/absolute';
import { crisprExample } from '../../lib/core/crispr';
import { resistomeExample } from '../../lib/core/resistome';
import { strainExample } from '../../lib/core/strains';
import type { Dataset, DatasetRef } from '../../lib/core/types';

export type TutorialId = NonNullable<Extract<DatasetRef, { kind: 'example' }>['example']>;
export const TUTORIALS: { id: TutorialId; title: string; /** one line on the card */ about: string; what: string; open: TabId; make: () => Dataset }[] = [
  { id: 'ibd', title: 'IBD vs healthy (16S genera)', about: 'Patients and controls: a tour of the main pages', what: 'The general tour: composition, diversity, differential abundance, enrichment, prediction, networks.', open: 'differential', make: exampleDataset },
  { id: 'timecourse', title: 'Antibiotic time course', about: '16 people at 6 times, on an antibiotic or a placebo', what: '16 subjects × 6 time points: trajectories, volatility, recovery; design formulas with subject as block.', open: 'longitudinal', make: timecourseDataset },
  { id: 'lowbiomass', title: 'Low-biomass study with blanks', about: 'Find contaminants with blanks and DNA concentrations', what: 'Extraction blanks, mock communities and DNA concentrations for contaminant detection.', open: 'qc', make: lowBiomassDataset },
  { id: 'functions', title: 'Pathway profiles (HUMAnN-like)', about: 'Pathways, and the genera behind them', what: 'MetaCyc pathways with the genera that contribute to each one.', open: 'functions', make: functionsDataset },
  { id: 'multiomics', title: 'Taxa + stool metabolome', about: 'Bacteria and metabolites of the same samples', what: 'A second table on the same samples: correlations, Mantel/Procrustes, sparse PLS.', open: 'integration', make: multiOmicsExample },
  { id: 'virome', title: 'IBD virome (vOTUs)', about: 'Viruses, their hosts and their lifestyles', what: 'geNomad/CheckV/iPHoP/BACPHLIP-style annotations, host range and virus–host coupling.', open: 'virome', make: viromeExample },
  { id: 'strains', title: 'Mother–infant strain sharing', about: 'Which strains do mothers and infants share?', what: 'StrainPhlAn-like distances for 18 families: persistence within infants, and strains shared by mothers and infants.', open: 'strains', make: strainExample },
  { id: 'absolute', title: 'IBD with microbial loads', about: 'Proportions against measured amounts', what: 'Flow-cytometry loads and a spike-in: absolute abundances, load by group, and taxa that change in proportion but not in amount.', open: 'absolute', make: () => absoluteExample(exampleDataset()) },
  { id: 'resistome', title: 'IBD with a resistome', about: 'Resistance genes by drug class, and on plasmids', what: 'Resistance genes by drug class, IBD vs control, genes on plasmids; the resistome as a dataset for every view.', open: 'resistome', make: () => resistomeExample(exampleDataset()) },
  { id: 'crispr', title: 'Virome + host CRISPR arrays', about: 'Spacers of the hosts, matched to viruses', what: 'Cas subtypes, spacer–virus matches as an immunity network, spacer sharing between samples, proviruses.', open: 'crispr', make: () => { const v = viromeExample(); const c = crisprExample(v); return { ...v, name: 'Example: IBD virome with host CRISPR arrays (simulated)', sequences: c.sequences, crispr: c.crispr }; } },
  { id: 'mags', title: 'Genome-resolved (MAGs)', about: 'Genome quality, lineages and growth rates', what: 'CheckM2 quality, GTDB lineages, DRAM modules, growth rates, breadth of coverage and assembly QC.', open: 'mags', make: magsExample },
];

/** The request that opens a tutorial; without `tab` the page stays. */
export const openTutorial = (id: TutorialId, tab?: TabId): Incoming => ({ name: TUTORIALS.find((t) => t.id === id)!.title, tab, elsewhere: { kind: 'example', example: id }, loading: 'Opening the example…', get: () => ({ dataset: tutorialDataset(id) }) });

export function tutorialDataset(id: TutorialId): Dataset {
  const tutorial = TUTORIALS.find((t) => t.id === id);
  if (!tutorial) throw Error('Unknown example dataset.');
  return { ...tutorial.make(), ref: { kind: 'example', example: id } };
}
