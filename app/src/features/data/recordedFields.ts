// Which samples of a study have a value for the fields that comparisons are often adjusted for, before the study is opened.
import type { MgnifyField } from '../../lib/io/remote';

/** 100% and "none" are said only when they are true */
export const percent = (n: number, of: number) => (!n ? 'none' : n >= of ? '100%' : `${Math.min(99, Math.max(1, Math.round((100 * n) / of)))}%`);

// submitters name these fields as they like; a name that is not clearly one of them is not taken for it
const NAMES: [string, RegExp][] = [
  ['age', /^(host_)?age(_in_years|_years)?$/], ['sex', /^(host_)?(sex|gender)$/], ['BMI', /^(host_)?(bmi|body_mass_index)$/],
  ['country', /^(country|geo_loc_name|geographic_location(_country.*)?)$/], ['disease', /^(host_)?(disease|diagnosis|disease_stat(e|us)|health_stat(e|us))$/],
];
/** In words, from the metadata that were read already: `read` samples, and for each kind the field with the most values. */
export function recordedText(fields: Pick<MgnifyField, 'name' | 'filled'>[], read: number): string {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');
  const found = NAMES.map(([name, is]) => ({ name, field: fields.filter((f) => is.test(plain(f.name))).sort((a, b) => b.filled - a.filled)[0] })), lacking = found.filter((f) => !f.field).map((f) => f.name);
  const said = found.flatMap(({ name, field: f }) => (f ? [`${name}${plain(f.name) === plain(name) ? '' : ` (${f.name.replace(/_/g, ' ')})`} ${f.filled} of ${read}`] : []));
  return [said.length && `Samples with a value: ${said.join(', ')}.`, lacking.length && `No field is named like ${lacking.length > 1 ? `${lacking.slice(0, -1).join(', ')} or ` : ''}${lacking[lacking.length - 1]}.`].filter(Boolean).join(' ');
}
