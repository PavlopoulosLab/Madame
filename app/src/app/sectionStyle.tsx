// Each section has an icon and an accent colour, used by the page header, the active sub-menu tab and the
// "on this page" links, so you can tell at a glance where you are without the pages looking different.
import type { ReactNode } from 'react';

export const SECTION_ICON: Record<string, ReactNode> = {
  network: <g strokeWidth="1.8" fill="none"><circle cx="6" cy="7" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="13" cy="18" r="3"/><path d="M9 7l6-1M8 9l4 6M17 9l-3 6"/></g>,
  virome: <g strokeWidth="1.8" fill="none"><path d="M12 2l6 3v6l-6 3-6-3V5zM12 14v6m-7 1 4-5h6l4 5"/></g>,
  integration: <g strokeWidth="1.8" fill="none"><path d="M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/></g>,
  data: <g fill="none" strokeWidth="2"><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></g>,
  what: <g><rect x="4" y="10" width="4" height="10" rx="1" /><rect x="10" y="5" width="4" height="15" rx="1" /><rect x="16" y="8" width="4" height="12" rx="1" /></g>,
  differs: <g fill="none" strokeWidth="2.2"><circle cx="9" cy="10" r="5" /><circle cx="15" cy="10" r="5" /><circle cx="12" cy="15" r="5" /></g>,
  // double helix with a phage-like head: genomes and viruses
  genomes: <g fill="none" strokeWidth="2"><path d="M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9" /><path d="M8.5 6.5h7M8.5 17.5h7" /></g>,
  time: <g fill="none" strokeWidth="2.2"><path d="M3 17l5-6 4 3 5-7 4 4" /></g>,
  modules: <g fill="none" strokeWidth="2"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" /></g>,
  report: <g fill="none" strokeWidth="2"><path d="M6 3h9l4 4v14H6z" /><path d="M9 12h7M9 16h7M9 8h3" /></g>,
  help: <g fill="none" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01" /></g>,
};

/** CSS variable holding each section's accent (defined in styles.css, with light and dark values) */
export const SECTION_ACCENT: Record<string, string> = {
  start: 'var(--teal)', data: 'var(--acc-data)', what: 'var(--teal)', differs: 'var(--coral)', genomes: 'var(--violet)',
  time: 'var(--acc-time)', modules: 'var(--acc-modules)', report: 'var(--acc-report)', help: 'var(--teal)',
};

/** tools whose files or databases a view works with (shown as logos in the page header) */
export const VIEW_TOOLS: Record<string, string[]> = {
  data: ['qiime2', 'dada2', 'biobakery', 'kraken2', 'mgnify'],
  public: ['mgnify'],
  marker: ['silva', 'unite', 'pr2', 'rrndb'],
  mapping: ['coverm', 'quast'],
  qc: ['r'],
  composition: ['krona'],
  krona: ['krona'],
  diversity: ['phyloseq'],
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
