// Names with numbers in the order of these numbers.
type Key = (string | number)[];

/** day -14, day -7, day 0; 0h, 0.5h, 1h; week 2, week 10. The order does not depend on the language of the browser.
 * A line before a number is a minus after a space (day -7), and after a letter only when the same word also stands right before a number
 * (T-1 beside T0); visit-1, 2020-01-05 and 3-4 cm have a hyphen. */
export function inNumberOrder(names: string[]): string[] {
  const NUMBER = /\d+(?:\.\d+)*/g, bare = new Set<string>();
  for (const name of names) for (const m of name.matchAll(NUMBER)) bare.add(name.slice(0, m.index).replace(/\+$/, ''));
  const key = (name: string): Key => {
    const out: Key = [];
    let from = 0;
    for (const m of name.matchAll(NUMBER)) {
      const before = name.slice(0, m.index), signed = /[-+\u2212]$/.test(before) ? before.slice(0, -1) : null;
      const sign = signed !== null && (/(^|[\s([,;:=])$/.test(signed) || (/\p{L}$/u.test(signed) && bare.has(signed)));
      const factor = sign && !before.endsWith('+') ? -1 : 1;
      out.push(name.slice(from, sign ? m.index - 1 : m.index));
      // 1.2.10 is a number of a version or a section
      if (m[0].split('.').length > 2) m[0].split('.').forEach((part, k) => out.push(...(k ? ['.'] : []), Number(part)));
      else out.push(factor * Number(m[0]));
      from = m.index + m[0].length;
    }
    return from < name.length ? [...out, name.slice(from)] : out;
  };
  const compare = (a: Key, b: Key) => {
    for (let k = 0; k < Math.min(a.length, b.length); k++) {
      const x = a[k], y = b[k]; // texts and numbers alternate, so both are of one kind
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { sensitivity: 'base' });
      if (d) return d;
    }
    return a.length - b.length;
  };
  return names.map((name) => ({ name, key: key(name) }))
    .sort((a, b) => compare(a.key, b.key) || a.name.localeCompare(b.name, 'en', { numeric: true, caseFirst: 'upper' })).map((x) => x.name);
}
