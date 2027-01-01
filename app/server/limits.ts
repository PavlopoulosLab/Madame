// Limits on what one process holds at a time, so that many large requests get a "try again" answer instead of using
// up the memory of the server.
import { ApiError } from './errors';

/** Memory shared by everything of one kind that is in progress. Bytes count when they arrive, so an idle upload keeps nobody
 * out. `own` and `allFull` are the answers when one address, or all together, hold too much. */
export function memoryBudget(total: number, perAddress: number, own: string, allFull: string) {
  const held = new Map<string, number>();
  let all = 0;
  return (ip: string) => {
    let mine = 0;
    /** Throws when `bytes` more would not fit. */
    const check = (bytes: number) => {
      if ((held.get(ip) ?? 0) + bytes > perAddress) throw new ApiError(429, own);
      if (all + bytes > total) throw new ApiError(503, allFull, { 'Retry-After': '60' });
    };
    return {
      check,
      add(bytes: number) {
        check(bytes);
        mine += bytes; all += bytes; held.set(ip, (held.get(ip) ?? 0) + bytes);
      },
      release() {
        const left = (held.get(ip) ?? 0) - mine;
        all -= mine; mine = 0;
        if (left > 0) held.set(ip, left); else held.delete(ip);
      },
    };
  };
}

/** Text without the mark that some Windows programs write first. */
export const utf8 = (body: Buffer) => body.toString('utf8').replace(/^\ufeff/, '');

const MAX_NESTED = 1_000_000;

/** Reads the JSON of an upload. In memory each {} or [] takes many times its two bytes, so one upload full of them could
 * end the server: more than a million are refused before anything is built. `message` is the answer to invalid JSON. */
export function parseJson(body: Buffer, message: string): any {
  let nested = 0;
  for (let i = 0; i < body.length; i++) if (body[i] === 0x7b || body[i] === 0x5b) nested++; // { and [
  if (nested > MAX_NESTED) throw new ApiError(413, 'The JSON has more than a million objects and lists.');
  try { return JSON.parse(utf8(body)); } catch { throw new ApiError(400, message); }
}

/** Runs the tasks it is given one after another. */
export function oneByOne() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const p = last.then(task);
    last = p.catch(() => undefined);
    return p;
  };
}
/** For uploads that are read as JSON and written to disk, so that only one of them is unpacked in memory at a time. */
export const storeInTurn = oneByOne();

/** At most `max` tasks at a time, and `perAddress` of them from one address. Up to `waiting` others wait (half of
 * them from one address, which may be a whole class); the rest get 429. A free place goes to the waiting address that has the fewest, then to the
 * oldest request. A client that leaves (`gone`) stops waiting. Resolves to a function that gives the place back. */
export function slots(max: number, perAddress: number, waiting: number, message: string, retryAfter = 60) {
  const active: string[] = [];
  const queue: { ip: string; start: () => void }[] = [];
  const places = (ip: string) => active.filter((x) => x === ip).length;
  const free = (ip: string) => active.length < max && places(ip) < perAddress;
  const next = () => {
    for (;;) {
      const [w] = queue.filter((x) => free(x.ip)).sort((a, b) => places(a.ip) - places(b.ip));
      if (!w) return;
      queue.splice(queue.indexOf(w), 1);
      active.push(w.ip);
      w.start();
    }
  };
  return (ip: string, gone: AbortSignal) => new Promise<() => void>((ok, fail) => {
    if (!free(ip) && (queue.length >= waiting || queue.filter((w) => w.ip === ip).length >= waiting / 2)) return fail(new ApiError(429, message, { 'Retry-After': String(retryAfter) }));
    const leave = () => { active.splice(active.indexOf(ip), 1); next(); };
    const entry = { ip, start: () => ok(leave) };
    queue.push(entry);
    gone.addEventListener('abort', () => {
      const i = queue.indexOf(entry);
      if (i >= 0) { queue.splice(i, 1); fail(new ApiError(499, 'The client closed the connection.')); }
    }, { once: true });
    next();
  });
}
