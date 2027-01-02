/** tools whose files or databases a view works with (shown as logos beside the page title) */
const VIEW_TOOLS: Record<string, string[]> = {
  data: ['qiime2', 'dada2', 'biobakery', 'kraken2', 'mgnify'],
  marker: ['silva', 'unite', 'pr2', 'rrndb'],
  mapping: ['coverm', 'quast'],
  qc: ['r'],
  composition: ['krona'],
  krona: ['krona'],
  diversity: ['phyloseq'],
  beta: ['phyloseq'],
  enrichment: ['bugsigdb'],
  ml: ['siamcat'],
  network: ['norma', 'arena3d', 'cytoscape'],
  heattree: ['itol'],
  functions: ['humann', 'picrust2'],
  mags: ['checkm2', 'gtdb', 'drep', 'dram', 'coptr'],
  virome: ['genomad', 'checkv', 'iphop', 'bacphlip', 'vcontact2'],
  strains: ['strainphlan', 'instrain'],
  resistome: ['card', 'amrfinder', 'genomad'],
  crispr: ['minced', 'cctyper', 'checkv', 'genomad', 'propagate'],
  code: ['r', 'bioconductor', 'phyloseq'],
};
export const toolsOf = (tab: string): string[] => VIEW_TOOLS[tab] ?? []; // a repository shows its own mark beside its search
