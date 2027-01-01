// Taxonomy string parsing for SILVA, Greengenes(2), GTDB, MetaPhlAn, MGnify and plain positional lineages.

const PREFIX_TO_RANK: Record<string, number> = {
  d: 0, k: 0, sk: 0, p: 1, c: 2, o: 3, f: 4, g: 5, s: 6, t: -1,
};

const UNINFORMATIVE = /^(uncultured|unidentified|unknown|unclassified|metagenome|ambiguous_taxa|incertae[ _]sedis|__|none|na|nan|)$/i;

export function cleanName(raw: string): string {
  let s = raw.trim().replace(/^"|"$/g, '').trim();
  s = s.replace(/(\S)\(\d{1,3}(\.\d+)?\)$/, '$1'); // mothur writes the bootstrap support right behind each name; “Blautia (2)” is a name
  s = s.replace(/^\[([^\]]*)\]$/, '$1');
  if (UNINFORMATIVE.test(s)) return '';
  // "_" counts as a letter for \b: SILVA writes uncultured_bacterium and human_gut_metagenome
  const words = s.replace(/_/g, ' ');
  if (/^uncultured\b/i.test(words) || /\bmetagenome$/i.test(words)) return '';
  // UNITE placeholders such as Ascomycota_ord_Incertae_sedis
  if (/[ _](phy|cls|ord|fam|gen)[ _]incertae[ _]sedis$/i.test(s)) return '';
  return s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

/** how SINTAX (USEARCH, VSEARCH) writes a lineage */
export const SINTAX = /^[dk]:[^,;]+(,[a-z]:|$)/;

/** Parse one lineage string into 7 ranks. */
export function parseLineage(str: string): string[] {
  const out = ['', '', '', '', '', '', ''];
  if (!str) return out;
  // SINTAX: d:Bacteria(1.0000),p:Firmicutes(0.98)
  if (SINTAX.test(str)) str = str.replace(/(^|,)([a-z]):/g, ';$2__');
  let parts = str.split(/[;|]/).map((p) => p.trim()).filter((p) => !/^root$/i.test(p));
  // an empty field between two names is a rank without a name; at the ends it comes from an extra separator
  while (parts.length && !parts[parts.length - 1]) parts.pop();
  while (parts.length && !parts[0] && (parts.length > 7 || /^(bacteria|archaea|eukaryota|fungi|viruses)$/i.test(parts[1]))) parts.shift();
  // PR2 (18S): Domain;Supergroup;Division;[Subdivision;]Class;Order;Family;Genus;Species without prefixes
  if (!parts.some((x) => /^[a-z]{1,2}__|^D_\d__/i.test(x)) && /^(eukaryota|bacteria|archaea)$/i.test(parts[0] ?? '') && (parts.length === 8 || parts.length === 9)) {
    parts = (parts.length === 8 ? [0, 2, 3, 4, 5, 6, 7] : [0, 2, 4, 5, 6, 7, 8]).map((i) => parts[i]);
  }
  let positional = 0;
  let sawPrefix = false;
  for (const part of parts) {
    // SILVA 132 style D_0__Bacteria
    let m = part.match(/^D_(\d)__(.*)$/);
    if (m) {
      const idx = Number(m[1]);
      if (idx <= 6) out[idx] = cleanName(m[2]);
      sawPrefix = true;
      continue;
    }
    m = part.match(/^([a-z]{1,2})__(.*)$/i);
    if (m) {
      const idx = PREFIX_TO_RANK[m[1].toLowerCase()];
      sawPrefix = true;
      if (idx === undefined || idx < 0) continue;
      let name = cleanName(m[2]);
      // MetaPhlAn species "Escherichia_coli" → "Escherichia coli"; Greengenes "s__coli" → "Genus coli"
      if (idx === 6 && name && !name.includes(' ') && out[5]) name = `${out[5]} ${name}`;
      // domain and kingdom share a place: MGnify writes sk__Bacteria;k__ and NCBI d__Bacteria;k__Bacillati, which both stay Bacteria
      if (idx === 0 && (!name || /^(bacteria|archaea)$/i.test(out[0])) && out[0]) continue;
      out[idx] = name;
      continue;
    }
    if (!sawPrefix && positional < 7) {
      out[positional] = cleanName(part);
      positional++;
    }
  }
  return out;
}

const RANK_HEADERS = [/^(kingdom|domain)$/i, /^(phylum|division)$/i, /^class$/i, /^order$/i, /^family$/i, /^genus$/i, /^species$/i];
/** Column of each of the 7 ranks in a table with one column per rank (-1 when absent). DADA2 writes tax.Genus beside boot.Genus. */
export const rankColumns = (header: string[]): number[] => RANK_HEADERS.map((re) => header.findIndex((h) => re.test(h.replace(/^tax\./i, ''))));

/** Lineage from one cell per rank, cleaned like a lineage string ("NA" and "uncultured" are no name). */
export function lineageFromRanks(cells: (string | undefined)[]): string[] {
  const out = cells.map((c) => cleanName((c ?? '').replace(/^\s*([a-z]{1,2}|D_\d)__/i, '')));
  // addSpecies writes the epithet alone: "coli" → "Escherichia coli"
  if (out[6] && !out[6].includes(' ') && out[5]) out[6] = `${out[5]} ${out[6]}`;
  return out;
}

export function looksLikeLineage(s: string): boolean {
  return /(^|[;|])\s*(d|k|p|c|o|f|g|s|sk)__/i.test(s) || /D_\d__/.test(s) || SINTAX.test(s) || (s.split(';').length >= 3);
}

/** Label for a lineage at a rank; falls back to the deepest known rank. */
export function labelAt(lineage: string[], rankIdx: number): { label: string; path: string[] } {
  const path: string[] = [];
  let lastKnown = '';
  for (let i = 0; i <= rankIdx; i++) {
    const v = lineage[i];
    if (v) {
      lastKnown = v;
      path.push(v);
    } else {
      path.push(lastKnown ? `unclassified ${lastKnown}` : 'Unassigned');
    }
  }
  return { label: path[rankIdx], path };
}
