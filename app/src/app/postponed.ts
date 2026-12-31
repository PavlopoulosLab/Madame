// Features that are left out of the menus, pages, examples and help until they are better validated. Their code, tests and
// data formats stay, and saved sessions that hold their data still open. To bring one back, delete it from this list.
const POSTPONED = new Set<string>([
  'glv', // generalised Lotka–Volterra interactions (Longitudinal analysis)
  'exchange', // metabolic complementarity between genomes (MAGs)
  'bgc', // biosynthetic gene clusters (MAGs)
  'crispr', // CRISPR arrays and immunity (its own page)
  'transmission', // who transmits strains to whom (Strain sharing); the sharing rates stay
  'activity', // RNA/DNA ratios (Functional profiles)
]);
export type Feature = 'glv' | 'exchange' | 'bgc' | 'crispr' | 'transmission' | 'activity';
export const offered = (feature: Feature | (string & {})) => !POSTPONED.has(feature);
