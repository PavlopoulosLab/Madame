import { RANKS, type Settings } from './types';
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
  groupField: str, groupA: str, groupB: str, alpha: x => fraction(x) && x !== 0,
  topN: x => count(x) && x !== 0, tree: choice('phylogeny','taxonomy'),
  excluded: strings, removedFeatures: strings, filters: list(x => categories(x) || range(x)),
  design: shape({ enabled: bool, main: str, covariates: strings, block: str, standardise: bool, mainAsFactor: bool },
    ['enabled','main','covariates','block','standardise']),
  magQuality: choice('medium','high'), minBreadth: fraction, lengthNorm: bool,
  viralFilter: shape({ minQuality: choice(...QUALITY_ORDER), minLength: positive, minCompleteness: x => positive(x) && Number(x) <= 100 }),
  marker: shape({ organelles: bool, unassigned: bool, offTarget: bool, minConfidence: fraction, copyNumber: bool }),
  absolute: shape({ method: choice('load','spike'), loadField: str, spike: strings, spikeAmount: positive,
    spikeField: str, massField: str, unit: str, qmp: bool }, ['method']),
};

// Older sessions may omit fields. Validate supplied values before merging with dataset defaults.
export function checkSettings(value: unknown, isRelative = false): asserts value is Partial<Settings> {
  if (!record(value)) throw Error('Analysis settings are missing.');
  if (isRelative && (value.normalisation === 'none' || value.normalisation === 'rarefy'))
    throw Error('Invalid analysis setting. Raw counts and rarefaction require original counts.');
  for (const [key, x] of Object.entries(value)) {
    if (!Object.prototype.hasOwnProperty.call(checks, key) || !checks[key as keyof Settings](x))
      throw Error('Invalid analysis setting “' + key + '”. Check the source file or shared link.');
  }
}
