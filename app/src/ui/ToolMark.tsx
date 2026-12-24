// Logos of the tools MADAME reads or links to (official logos only; sources in public/logos/SOURCES.txt).
// Each logo sits in a small chip whose background suits it, so dark-text logos stay readable in dark mode and
// white-text logos stay readable in light mode. Tools without an official logo are shown by name.
import { useSyncExternalStore } from 'react';

interface LogoDef { src: string; srcDark?: string; bg?: 'light' | 'mid' | 'dark'; h?: number; /** written beside a logo that cannot be read at this size */ name?: string; label: string; url?: string }
const L = (f: string) => `./logos/${f}`;
export const TOOL_LOGOS: Record<string, LogoDef> = {
  qiime2: { src: L('qiime2.svg'), srcDark: L('qiime2-inv.svg'), label: 'QIIME 2', url: 'https://qiime2.org' },
  dada2: { src: L('dada2.png'), bg: 'light', label: 'DADA2', url: 'https://benjjneb.github.io/dada2/' },
  biobakery: { src: L('biobakery.png'), name: 'bioBakery', label: 'bioBakery (MetaPhlAn, HUMAnN)', url: 'https://github.com/biobakery/biobakery' },
  metaphlan: { src: L('biobakery.png'), name: 'MetaPhlAn', label: 'MetaPhlAn (bioBakery)', url: 'https://github.com/biobakery/MetaPhlAn' },
  humann: { src: L('biobakery.png'), name: 'HUMAnN', label: 'HUMAnN (bioBakery)', url: 'https://github.com/biobakery/humann' },
  kraken2: { src: L('kraken2.png'), bg: 'dark', h: 14, label: 'Kraken 2', url: 'https://ccb.jhu.edu/software/kraken2/' },
  mgnify: { src: L('mgnify.svg'), srcDark: L('mgnify-white.svg'), label: 'MGnify', url: 'https://www.ebi.ac.uk/metagenomics' },
  gtdb: { src: L('gtdb.svg'), bg: 'mid', name: 'GTDB', label: 'GTDB / GTDB-Tk', url: 'https://gtdb.ecogenomic.org' },
  dram: { src: L('dram.png'), bg: 'light', name: 'DRAM', label: 'DRAM', url: 'https://github.com/WrightonLabCSU/DRAM' },
  genomad: { src: L('genomad.svg'), srcDark: L('genomad-dark.svg'), label: 'geNomad', url: 'https://portal.nersc.gov/genomad/' },
  bugsigdb: { src: L('bugsigdb.png'), label: 'BugSigDB', url: 'https://bugsigdb.org' },
  silva: { src: L('silva.svg'), bg: 'light', label: 'SILVA', url: 'https://www.arb-silva.de' },
  unite: { src: L('unite.svg'), bg: 'light', label: 'UNITE', url: 'https://unite.ut.ee' },
  pr2: { src: L('pr2.png'), label: 'PR2', url: 'https://pr2-database.org' },
  bioconductor: { src: L('bioconductor.svg'), bg: 'light', label: 'Bioconductor', url: 'https://bioconductor.org' },
  r: { src: L('r.svg'), label: 'R', url: 'https://www.r-project.org' },
  phyloseq: { src: L('phyloseq.png'), name: 'phyloseq', label: 'phyloseq', url: 'https://joey711.github.io/phyloseq/' },
  siamcat: { src: L('siamcat.png'), label: 'SIAMCAT', url: 'https://siamcat.embl.de' },
  krona: { src: L('krona.png'), bg: 'light', label: 'Krona', url: 'https://github.com/marbl/Krona' },
  norma: { src: L('norma.svg'), label: 'NORMA', url: 'https://normaviz.org' },
  arena3d: { src: L('arena3d-light.webp'), srcDark: L('arena3d-dark.webp'), label: 'Arena3D', url: 'https://arena3d.org' },
  itol: { src: L('itol.png'), bg: 'light', label: 'iTOL', url: 'https://itol.embl.de' },
  cytoscape: { src: L('cytoscape.svg'), label: 'Cytoscape', url: 'https://cytoscape.org' },
};
/** tools without an official logo: shown as a name chip */
const NAMES: Record<string, string> = { strainphlan: 'StrainPhlAn', instrain: 'inStrain', card: 'CARD / RGI', amrfinder: 'AMRFinderPlus', minced: 'MinCED', cctyper: 'CRISPRCasTyper', propagate: 'PropagAtE', picrust2: 'PICRUSt2', checkm2: 'CheckM2', checkv: 'CheckV', iphop: 'iPHoP', vcontact2: 'vConTACT2', bracken: 'Bracken', drep: 'dRep', coverm: 'CoverM', rrndb: 'rrnDB', bacphlip: 'BACPHLIP', phatyp: 'PhaTYP', quast: 'QUAST', coptr: 'CoPTR' };

const darkNow = () => document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
const sub = (f: () => void) => {
  const mo = new MutationObserver(f); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)'); mq?.addEventListener('change', f);
  return () => { mo.disconnect(); mq?.removeEventListener('change', f); };
};

export function ToolMark({ id, h = 18, link = false }: { id: string; h?: number; link?: boolean }) {
  const dark = useSyncExternalStore(sub, darkNow, () => false);
  const d = TOOL_LOGOS[id];
  if (!d) return NAMES[id] ? <span className="tool-mark text">{NAMES[id]}</span> : null;
  const src = dark && d.srcDark ? d.srcDark : d.src;
  // logos that only work on one background get that background; others sit on the page colour
  const bg = d.srcDark ? '' : d.bg === 'dark' || d.bg === 'mid' ? ` on-${d.bg}` : d.bg === 'light' && dark ? ' on-light' : '';
  const img = <><img src={src} alt={d.name ? '' : d.label} title={d.label} style={{ height: d.h ?? h }} loading="lazy" />{d.name && <span className="tool-name">{d.name}</span>}</>;
  return link && d.url
    ? <a className={'tool-mark' + bg} href={d.url} target="_blank" rel="noreferrer noopener">{img}</a>
    : <span className={'tool-mark' + bg}>{img}</span>;
}

export function ToolMarks({ ids, h, link, label }: { ids: string[]; h?: number; link?: boolean; label?: string }) {
  return <span className="tool-marks">{label && <span className="tool-marks-label">{label}</span>}{ids.map((t) => <ToolMark key={t} id={t} h={h} link={link} />)}</span>;
}
