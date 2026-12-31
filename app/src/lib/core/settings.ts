import { DISTANCES } from '../stats/diversity';
import { PERMUTATIONS } from '../stats/permanova';
import { PHYLO_DISTANCES } from '../stats/phylo';
import { RANKS, asMeasured, type Dataset, type Settings } from './types';
import { QUALITY_ORDER } from './virome';

type Check = (v: unknown) => boolean;
const str: Check = v => typeof v === 'string';
const bool: Check = v => typeof v === 'boolean';
const list = (check: Check): Check => v => Array.isArray(v) && v.every(check);
const strings = list(str);
const number: Check = v => Number.isFinite(v);
const positive: Check = v => number(v) && Number(v) >= 0;
const fraction: Check = v => positive(v) && Number(v) <= 1;
const count: Check = v => positive(v) && Number.isSafeInteger(v);
const choice = (...opts: string[]): Check => v => typeof v === 'string' && opts.includes(v);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const shape = (checks: Record<string, Check>, required: string[] = []): Check => v =>
  record(v) && required.every(k => Object.prototype.hasOwnProperty.call(v, k)) &&
  Object.entries(v).every(([k, x]) => Object.prototype.hasOwnProperty.call(checks, k) && checks[k](x));
const bound: Check = x => x === null || number(x);
const range = shape({ kind: choice('range'), field: str, min: bound, max: bound, keepMissing: bool }, ['kind','field']);
const categories = shape({ kind: choice('in'), field: str, values: strings }, ['kind','field','values']);
const checks: Record<keyof Settings, Check> = {
  rank: choice(...RANKS), normalisation: choice('relative','clr','rarefy','none','absolute'),
  minDepth: count, minCount: count, minCountPrev: fraction, minPrevalence: fraction,
  minRelAbundance: fraction, varFilter: choice('iqr','sd','cv'), varDrop: fraction,
  groupField: str, groupA: str, groupB: str, alpha: x => fraction(x) && x !== 0 && x !== 1,
  topN: x => count(x) && x !== 0, tree: choice('phylogeny','taxonomy'),
  excluded: strings, removedFeatures: strings, filters: list(x => categories(x) || range(x)),
  design: shape({ enabled: bool, main: str, covariates: strings, block: str, standardise: bool, mainAsFactor: bool },
    ['enabled','main','covariates','block','standardise']),
  distance: choice(...DISTANCES, ...PHYLO_DISTANCES), permutations: x => PERMUTATIONS.includes(x as number),
  magQuality: choice('medium','high'), minBreadth: fraction, lengthNorm: bool,
  viralFilter: shape({ minQuality: choice(...QUALITY_ORDER), minLength: positive, minCompleteness: x => positive(x) && Number(x) <= 100 }),
  marker: shape({ organelles: bool, unassigned: bool, offTarget: bool, minConfidence: fraction, copyNumber: bool }),
  absolute: shape({ method: choice('load','spike'), loadField: str, spike: strings, spikeAmount: positive,
    spikeField: str, massField: str, unit: str, qmp: bool }, ['method']),
};

export function validateAlpha(alpha:number) {
  if (!Number.isFinite(alpha) || alpha<=0 || alpha>=1) throw Error('Alpha must be a finite number strictly between 0 and 1.');
}

export function assertContrast(a:number[],b:number[],size:number) {
  const all=[...a,...b];
  if (Math.min(a.length,b.length)<2 || new Set(all).size!==all.length ||
    all.some(i=>!Number.isInteger(i)||i<0||i>=size))
    throw Error('Choose two non-overlapping groups with at least two distinct observations each.');
}

export function checkFields(ds: Dataset, st: Partial<Settings>) {
  const d = st.design;
  const fields = [st.groupField, ...(st.filters ?? []).map(f => f.field)];
  if (d?.enabled) fields.push(d.main, d.block, ...d.covariates);
  if (st.absolute) {
    const a = st.absolute;
    if (a.method === 'load' && !a.loadField?.trim()) throw Error('Select a measured microbial load field.');
    if (a.method === 'spike' && (!a.spike?.length || a.spike.some(f=>!ds.features.includes(f)) ||
      (!a.spikeField && !(Number(a.spikeAmount)>0)))) throw Error('Specify spike features and a positive amount.');
    if (a.qmp && ds.isRelative) throw Error('QMP requires original counts.');
    fields.push(a.method === 'load' ? a.loadField : a.spikeField, a.massField);
  }
  for (const field of fields) {
    if (field && !ds.metaFields.includes(field))
      throw Error('Missing metadata field “' + field + '”. Load the original data or open a saved session.');
  }
}

// Older sessions may omit fields. Validate supplied values before merging with dataset defaults.
export function checkSettings(value: unknown, data: Pick<Dataset, 'isRelative' | 'measure'> = { isRelative: false }): asserts value is Partial<Settings> {
  if (!record(value)) throw Error('Analysis settings are missing.');
  if (value.normalisation === 'absolute' && !value.absolute)
    throw Error('Invalid analysis setting. Configure absolute abundance before selecting this scale.');
  if (value.groupA && value.groupA === value.groupB)
    throw Error('Reference and comparison groups must differ.');
  if (data.isRelative && (value.normalisation === 'rarefy' || (value.normalisation === 'none' && !asMeasured(data))))
    throw Error('Invalid analysis setting. Raw counts and rarefaction require original counts.');
  if (Array.isArray(value.filters)) {
    for (const f of value.filters) {
      if (!f?.field || (f.kind === 'range' && f.min != null && f.max != null && f.min > f.max))
        throw Error('Invalid analysis setting “filters”. Check the field and range.');
    }
  }
  for (const [key, x] of Object.entries(value)) {
    if (!Object.prototype.hasOwnProperty.call(checks, key) || !checks[key as keyof Settings](x))
      throw Error('Invalid analysis setting “' + key + '”. Check the source file or shared link.');
  }
}
