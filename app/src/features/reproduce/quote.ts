// Names in the API snippets come from the data or a link, so they are quoted: pasted into a terminal, nothing in them runs.
/** One argument of a shell command. */
export const sh = (s: string) => `'${s.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/'/g, `'\\''`)}'`;
/** A string in Python or R. */
export const lit = (v: unknown) => JSON.stringify(String(v));
/** A file field of curl; inside its own quotes, a semicolon or comma in the name has no meaning. */
export const curlFile = (k: string, name: string) => `-F ${sh(`${k}=@"${name.replace(/[\\"]/g, '\\$&')}"`)}`;
