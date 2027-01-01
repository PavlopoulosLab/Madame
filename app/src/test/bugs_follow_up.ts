// Follow-ups of the second bug hunt: filters after a rename, and figure colours after the twentieth.
import assert from 'node:assert/strict';
import { keptSamples, percentText, renamedFilters } from '../lib/core/subset';
import { TAXON_COLORS, shade } from '../ui/palette';
import type { Dataset, SampleFilter } from '../lib/core/types';

const data = (groups: string[]): Dataset => {
  const samples = groups.map((_, i) => `S${i}`);
  return { name: 't', samples, features: [], counts: [], taxonomy: {}, metaFields: ['g'], metadata: Object.fromEntries(samples.map((s, i) => [s, { g: groups[i] }])), notes: [] } as unknown as Dataset;
};
const before = data(['case', 'case', 'ctrl', 'other', 'Case']);
const filter = (values: string[]): SampleFilter[] => [{ kind: 'in', field: 'g', values }];
const kept = (after: Dataset, f: SampleFilter[]) => keptSamples(after, { filters: renamedFilters(f, before, after) }).join();

// a new name: the same samples stay
assert.equal(kept(data(['Disease', 'Disease', 'ctrl', 'other', 'Case']), filter(['case', 'ctrl'])), 'S0,S1,S2');
// merged into a group that the filter keeps, and into one that it leaves out
const merged = data(['Case', 'Case', 'ctrl', 'other', 'Case']);
assert.equal(kept(merged, filter(['case', 'Case', 'ctrl'])), 'S0,S1,S2,S4');
assert.equal(kept(merged, filter(['case', 'ctrl'])), 'S2', 'a group that was left out does not come back');
// nothing renamed: the same object, so that no setting changes
const same = filter(['case']);
assert.equal(renamedFilters(same, before, data(['case', 'ctrl', 'ctrl', 'other', 'Case'])), same);
assert.equal(percentText(0.125), '12.5');
assert.equal(new Set(Array.from({ length: 60 }, (_, k) => shade(TAXON_COLORS, k))).size, 60, 'sixty taxa, sixty colours');
console.log('follow-ups: filters follow a new name, colours do not repeat');
