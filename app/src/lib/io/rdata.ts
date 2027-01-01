// Reads R's data files (.rda, .RData) in the browser without R: unpacking (gzip, bzip2, xz), then R's XDR serialisation (RDX2 and
// RDX3). Used for curatedMetagenomicData and for the published studies that live in R packages.
import { gunzipSync } from 'fflate';

const CRC = new Uint32Array(256).map((_, i) => { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; return c; });

/** Decompresses bzip2, also several streams one after another, and checks the checksum of every block and stream. */
export function bunzip2(src: Uint8Array, maxOut = 400e6): Uint8Array {
  let at = 0, hold = 0, have = 0, out = new Uint8Array(Math.min(maxOut, Math.max(1 << 16, src.length * 12))), n = 0;
  const fail = (why: string): never => { throw new Error(`The bzip2 file is damaged (${why}).`); };
  const bits = (k: number): number => { // k <= 24
    while (have < k) { if (at >= src.length) fail('it ends too early'); hold = (hold << 8) | src[at++]; have += 8; }
    have -= k;
    const v = (hold >>> have) & ((1 << k) - 1);
    hold &= (1 << have) - 1;
    return v;
  };
  const word = () => ((bits(16) << 16) | bits(16)) | 0;
  while (at < src.length) {
    if (bits(24) !== 0x425a68) fail('no BZh');
    const level = bits(8) - 48;
    if (level < 1 || level > 9) fail('block size');
    const max = level * 100000, tt = new Uint32Array(max);
    let whole = 0;
    for (;;) {
      const a = bits(24), b = bits(24);
      if (a === 0x177245 && b === 0x385090) { if (word() !== (whole | 0)) fail('checksum of the file'); break; }
      if (a !== 0x314159 || b !== 0x265359) fail('no block');
      const expected = word();
      if (bits(1)) fail('randomised blocks are not supported');
      const origin = bits(24), ranges = bits(16), symbols: number[] = [];
      for (let i = 0; i < 16; i++) if (ranges & (0x8000 >> i)) { const some = bits(16); for (let j = 0; j < 16; j++) if (some & (0x8000 >> j)) symbols.push(i * 16 + j); }
      const size = symbols.length + 2, groups = bits(3), selectors = new Uint8Array(bits(15));
      if (size < 3 || groups < 2 || groups > 6 || !selectors.length) fail('tables');
      const order = [0, 1, 2, 3, 4, 5];
      for (let i = 0; i < selectors.length; i++) { let j = 0; while (bits(1)) if (++j >= groups) fail('selectors'); const g = order.splice(j, 1)[0]; order.unshift(g); selectors[i] = g; }
      const tables = Array.from({ length: groups }, () => {
        const lengths = new Uint8Array(size), count = new Int32Array(21), limit = new Int32Array(22), base = new Int32Array(22), perm = new Uint16Array(size);
        let l = bits(5);
        for (let i = 0; i < size; i++) { for (;;) { if (l < 1 || l > 20) fail('code lengths'); if (!bits(1)) break; l += bits(1) ? -1 : 1; } lengths[i] = l; count[l]++; }
        let code = 0, done = 0;
        for (let k = 1; k <= 20; k++) { base[k] = done - code; code += count[k]; limit[k] = code - 1; done += count[k]; code <<= 1; }
        for (let k = 1, p = 0; k <= 20; k++) for (let i = 0; i < size; i++) if (lengths[i] === k) perm[p++] = i;
        return { limit, base, perm, count };
      });
      const front = symbols.slice(), freq = new Int32Array(256);
      let len = 0, run = 0, step = 1, group = 0, left = 0, t = tables[0];
      for (;;) {
        if (!left) { if (group >= selectors.length) fail('selectors'); t = tables[selectors[group++]]; left = 50; }
        left--;
        let k = 1, v = bits(1);
        while (!t.count[k] || v > t.limit[k]) { if (++k > 20) fail('code'); v = (v << 1) | bits(1); }
        const s = t.perm[t.base[k] + v];
        if (s < 2) { run += step << s; step <<= 1; if (run > max) fail('run'); continue; }
        if (run) { const b0 = front[0]; if (len + run > max) fail('block length'); freq[b0] += run; tt.fill(b0, len, len + run); len += run; run = 0; step = 1; }
        if (s === size - 1) break;
        const b0 = front[s - 1]; for (let j = s - 1; j > 0; j--) front[j] = front[j - 1]; front[0] = b0;
        if (len >= max) fail('block length');
        freq[b0]++; tt[len++] = b0;
      }
      if (origin >= len) fail('origin');
      for (let i = 0, sum = 0; i < 256; i++) { const f = freq[i]; freq[i] = sum; sum += f; }
      for (let i = 0; i < len; i++) tt[freq[tt[i] & 255]++] |= i << 8;
      let p = tt[origin] >>> 8, same = 0, last = -1, crc = -1;
      for (let i = 0; i < len; i++) {
        const x = tt[p], b0 = x & 255; p = x >>> 8;
        const times = same === 4 ? b0 : 1, byte = same === 4 ? last : b0;
        if (same === 4) { same = 0; last = -1; } else if (b0 === last) same++; else { same = 1; last = b0; }
        if (n + times > out.length) { if (n + times > maxOut) throw new Error('The file is larger than expected.'); const more = new Uint8Array(Math.min(maxOut, out.length * 2 + 256)); more.set(out.subarray(0, n)); out = more; }
        for (let j = 0; j < times; j++) { out[n++] = byte; crc = (crc << 8) ^ CRC[((crc >>> 24) ^ byte) & 255]; }
      }
      if (~crc !== expected) fail('checksum of a block');
      whole = ((whole << 1) | (whole >>> 31)) ^ expected;
    }
    have -= have % 8; hold &= (1 << have) - 1; // a new stream starts at a whole byte
    at -= have / 8; have = 0; hold = 0;
  }
  return out.subarray(0, n);
}

const CRC_LE = new Uint32Array(256).map((_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c; });
/** CRC-32 as in gzip and xz. Needs no secure page, unlike SHA-256. */
export function crc32(b: Uint8Array): number { let c = -1; for (let i = 0; i < b.length; i++) c = CRC_LE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
/** CRC-64 (ECMA-182, as in xz): the low and the high 32 bits. */
const CRC64 = Array.from({ length: 256 }, (_, i) => { let lo = i, hi = 0; for (let k = 0; k < 8; k++) { const odd = lo & 1; lo = (lo >>> 1) | (hi << 31); hi >>>= 1; if (odd) { lo ^= 0xd7870f42; hi ^= 0xc96c5795; } } return [lo | 0, hi | 0]; });
const C64LO = Int32Array.from(CRC64, (x) => x[0]), C64HI = Int32Array.from(CRC64, (x) => x[1]);
function crc64(b: Uint8Array): [number, number] { let lo = -1, hi = -1; for (let i = 0; i < b.length; i++) { const t = (lo ^ b[i]) & 255; lo = ((lo >>> 8) | (hi << 24)) ^ C64LO[t]; hi = (hi >>> 8) ^ C64HI[t]; } return [~lo >>> 0, ~hi >>> 0]; }

/** Decompresses .xz with its one common filter, LZMA2, and checks every checksum. Written from the .xz file format 1.2.1 and the
 * LZMA specification of the LZMA SDK, both in the public domain. */
export function unxz(src: Uint8Array, maxOut = 400e6): Uint8Array {
  const fail = (why: string): never => { throw new Error(`The xz file is damaged (${why}).`); };
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength), u32 = (i: number) => (i + 4 > src.length ? fail('it ends too early') : view.getUint32(i, true));
  let at = 0, n = 0, out = new Uint8Array(Math.min(maxOut, Math.max(1 << 16, src.length * 8)));
  const room = (more: number) => { if (n + more <= out.length) return; if (n + more > maxOut) throw new Error('The file is larger than expected.'); const b = new Uint8Array(Math.min(maxOut, Math.max(out.length * 2, n + more))); b.set(out.subarray(0, n)); out = b; };
  const vli = () => { let v = 0; for (let k = 0; k < 9; k++) { const b = at < src.length ? src[at++] : fail('it ends too early'); v += (b & 127) * 2 ** (7 * k); if (b < 128) { if (!b && k) fail('a number'); return v; } } return fail('a number'); };
  const checked = (from: number) => { if (u32(at) !== crc32(src.subarray(from, at))) fail('checksum of a header'); at += 4; };

  // the state of LZMA lives across the chunks of a block
  const probs = new Uint16Array(1984 + 0x300 * 16), rep = [0, 0, 0, 0]; // lc + lp is at most 4 in LZMA2
  const IS_REP = 192, IS_REP0 = 204, IS_REP1 = 216, IS_REP2 = 228, IS_REP0_LONG = 240, SLOT = 432, POS = 688, ALIGN = 816, LEN = 832, REP_LEN = 1346, LITERAL = 1984;
  let state = 0, lc = 0, lp = 0, pb = 0, dict = 0;
  const reset = () => { probs.fill(1024); state = 0; rep.fill(0); };

  function lzma(packed: number, size: number) { // one chunk: range coder, literals and matches
    const end = at + packed, stop = n + size;
    if (packed < 5 || end > src.length) fail('it ends too early');
    room(size);
    if (src[at++]) fail('range coder');
    let range = 0xffffffff, code = view.getUint32(at); at += 4;
    const bit = (i: number) => {
      const p = probs[i], bound = (range >>> 11) * p;
      let b = 0;
      if (code < bound) { range = bound; probs[i] = p + ((2048 - p) >> 5); } else { code -= bound; range -= bound; probs[i] = p - (p >> 5); b = 1; }
      if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | src[at++]) >>> 0; }
      return b;
    };
    const tree = (base: number, bits: number) => { let m = 1; for (let k = 0; k < bits; k++) m = (m << 1) | bit(base + m); return m - (1 << bits); };
    const reverse = (base: number, bits: number) => { let m = 1, s = 0; for (let k = 0; k < bits; k++) { const b = bit(base + m); m = (m << 1) | b; s |= b << k; } return s; };
    const direct = (bits: number) => { let v = 0; for (; bits; bits--) { range >>>= 1; const b = code >= range ? 1 : 0; if (b) code -= range; v = v * 2 + b; if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | src[at++]) >>> 0; } } return v; };
    const length = (base: number, pos: number) => (!bit(base) ? tree(base + 2 + (pos << 3), 3) : !bit(base + 1) ? 8 + tree(base + 130 + (pos << 3), 3) : 16 + tree(base + 258, 8));
    while (n < stop) {
      const pos = (n - dict) & ((1 << pb) - 1);
      if (!bit((state << 4) + pos)) {
        const before = n > dict ? out[n - 1] : 0, base = LITERAL + 0x300 * ((((n - dict) & ((1 << lp) - 1)) << lc) + (before >> (8 - lc)));
        let m = 1;
        if (state >= 7) { let match = out[n - rep[0] - 1]; do { const mb = (match >> 7) & 1; match <<= 1; const b = bit(base + ((1 + mb) << 8) + m); m = (m << 1) | b; if (mb !== b) break; } while (m < 256); }
        while (m < 256) m = (m << 1) | bit(base + m);
        out[n++] = m;
        state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
        continue;
      }
      let len: number;
      if (bit(IS_REP + state)) {
        if (n === dict) fail('a match');
        if (!bit(IS_REP0 + state)) {
          if (!bit(IS_REP0_LONG + (state << 4) + pos)) { if (rep[0] >= n - dict) fail('a match'); out[n] = out[n - rep[0] - 1]; n++; state = state < 7 ? 9 : 11; continue; }
        } else {
          let d: number;
          if (!bit(IS_REP1 + state)) d = rep[1];
          else { if (!bit(IS_REP2 + state)) d = rep[2]; else { d = rep[3]; rep[3] = rep[2]; } rep[2] = rep[1]; }
          rep[1] = rep[0]; rep[0] = d;
        }
        len = length(REP_LEN, pos); state = state < 7 ? 8 : 11;
      } else {
        rep[3] = rep[2]; rep[2] = rep[1]; rep[1] = rep[0];
        len = length(LEN, pos); state = state < 7 ? 7 : 10;
        const slot = tree(SLOT + (Math.min(len, 3) << 6), 6);
        if (slot < 4) rep[0] = slot;
        else {
          const k = (slot >> 1) - 1, d = (2 | (slot & 1)) * 2 ** k;
          rep[0] = slot < 14 ? d + reverse(POS + d - slot, k) : d + direct(k - 4) * 16 + reverse(ALIGN, 4);
        }
      }
      len += 2;
      if (rep[0] >= n - dict || n + len > stop) fail('a match');
      for (let from = n - rep[0] - 1; len; len--) out[n++] = out[from++];
    }
    if (at !== end || code) fail('range coder');
  }

  while (at < src.length) {
    if (at && at % 4 === 0 && !u32(at)) { at += 4; continue; } // padding between streams
    const head = at, kind = src[at + 7];
    if (src.length < at + 32 || ![0xfd, 0x37, 0x7a, 0x58, 0x5a, 0, 0].every((x, i) => src[head + i] === x)) fail('no xz header');
    if (![0, 1, 4].includes(kind)) throw new Error('This xz file has a kind of checksum that is not supported.');
    at += 8; checked(head + 6);
    const sizes: [number, number][] = [];
    while (src[at]) { // blocks
      const from = at, size = (src[at] + 1) * 4, flags = src[at + 1];
      if (at + size > src.length) fail('it ends too early');
      at += 2;
      if (flags & 0x3f) throw new Error('This xz file uses a filter that is not supported.');
      const packed = flags & 64 ? vli() : -1, unpacked = flags & 128 ? vli() : -1;
      if (vli() !== 0x21 || vli() !== 1) throw new Error('This xz file uses a filter that is not supported.');
      at = from + size - 4; checked(from);
      const body = at, start = n;
      for (let fresh = true; ;) { // chunks of LZMA2
        const c = src[at++];
        if (!c) break;
        if (c === undefined || (c > 2 && c < 128)) fail('a chunk');
        if (fresh && c !== 1 && c < 0xe0) fail('a chunk');
        fresh = false;
        if (c === 1 || c >= 0xe0) dict = n;
        if (c < 128) { const size = view.getUint16(at) + 1; at += 2; if (at + size > src.length) fail('it ends too early'); room(size); out.set(src.subarray(at, at + size), n); at += size; n += size; continue; }
        const size = ((c & 31) << 16) + view.getUint16(at) + 1, small = view.getUint16(at + 2) + 1; at += 4;
        if (c >= 0xc0) { let p = src[at++]; if (p > 224) fail('properties'); lc = p % 9; p = (p - lc) / 9; lp = p % 5; pb = (p - lp) / 5; if (lc + lp > 4) fail('properties'); }
        if (c >= 0xa0) reset();
        lzma(small, size);
      }
      if ((packed >= 0 && packed !== at - body) || (unpacked >= 0 && unpacked !== n - start)) fail('size of a block');
      sizes.push([at - from + (kind && (kind === 1 ? 4 : 8)), n - start]); // as in the index: without the padding, with the checksum
      while ((at - from) % 4) if (src[at++]) fail('padding');
      const data = out.subarray(start, n);
      if (kind === 1) { if (u32(at) !== crc32(data)) fail('checksum of a block'); at += 4; }
      if (kind === 4) { const [lo, hi] = crc64(data); if (u32(at) !== lo || u32(at + 4) !== hi) fail('checksum of a block'); at += 8; }
    }
    const index = at++;
    if (vli() !== sizes.length) fail('index');
    for (const [a, b] of sizes) if (vli() !== a || vli() !== b) fail('index');
    while ((at - index) % 4) if (src[at++]) fail('padding');
    checked(index);
    const size = at - index;
    if (u32(at) !== crc32(src.subarray(at + 4, at + 10)) || (u32(at + 4) + 1) * 4 !== size || src[at + 8] || src[at + 9] !== kind || src[at + 10] !== 0x59 || src[at + 11] !== 0x5a) fail('end of the file');
    at += 12;
  }
  return out.subarray(0, n);
}

/** Unpacks what R's save() writes: gzip, bzip2, xz or nothing. */
export function unpackR(file: Uint8Array): Uint8Array {
  if (file[0] === 0x1f && file[1] === 0x8b) {
    let out: Uint8Array | undefined;
    try { out = gunzipSync(file); } catch { /* said below */ }
    // fflate does not look at the checksum and the size at the end of the file
    const end = new DataView(file.buffer, file.byteOffset + file.length - 8, 8);
    if (!out || end.getUint32(0, true) !== crc32(out) || end.getUint32(4, true) !== out.length) throw new Error('The gzip file is damaged.');
    return out;
  }
  if (file[0] === 0x42 && file[1] === 0x5a) return bunzip2(file);
  if (file[0] === 0xfd && file[1] === 0x37) return unxz(file);
  return file;
}

export type RValue = null | string | RVector | RList | RObject;
export interface RVector { values: (string | null)[] | Float64Array | Int32Array; attributes: Record<string, RValue> }
/** a list, a data frame or a pairlist; the names are in attributes.names */
export interface RList { list: RValue[]; attributes: Record<string, RValue> }
/** an S4 object such as one of phyloseq: its slots, and its class under `class` */
export interface RObject { slots: Record<string, RValue> }
export const NA_INT = -2147483648;
/** R's NA among the doubles, which JavaScript cannot tell from NaN by value: the low word is 1954. Missing either way. */

/** The objects of a .rda file (version 2 or 3, XDR). Data are read; functions, environments and other code are refused. */
export function readRda(bytes: Uint8Array): Record<string, RValue> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), utf8 = new TextDecoder(), refs: string[] = [];
  let at = 7, depth = 0;
  const damaged = (): never => { throw new Error('The .rda file is damaged.'); };
  const head = String.fromCharCode(...bytes.subarray(0, 7));
  if (!/^RDX[23]\nX\n$/.test(head)) throw new Error('This is not an .rda file in the format of R.');
  const int = () => { const v = view.getInt32(at); at += 4; return v; };
  const length = (size: number) => { const n = int(); if (n < 0 || n * size > bytes.length - at) damaged(); return n; };
  const chars = (flags: number) => { const n = int(); if (n === -1) return null; if (n < 0 || n > bytes.length - at) damaged(); at += n;
    const b = bytes.subarray(at - n, at); return flags & (1 << 14) ? String.fromCharCode(...b) : utf8.decode(b); };
  const symbol = (flags: number): string => { if ((flags & 255) === 255) return refs[(flags >>> 8 || int()) - 1] ?? damaged(); if ((flags & 255) !== 1) damaged(); const s = chars(int()) ?? 'NA'; refs.push(s); return s; };
  function cells(flags: number): [string, RValue][] { // a pairlist from its first cell on
    const out: [string, RValue][] = [];
    for (; (flags & 255) === 2; flags = int()) { if (flags & 0x200) cells(int()); const tag = flags & 0x400 ? symbol(int()) : ''; out.push([tag, item()]); }
    if ((flags & 255) !== 254) out.push(['', item(flags)]); // a pair whose second half is no list
    return out;
  }
  const pairs = (flags: number): Record<string, RValue> => Object.assign(Object.create(null), Object.fromEntries(cells(flags)));
  const vector = (x: RValue | undefined): RVector => (x && typeof x === 'object' && 'values' in x ? x : damaged());
  function altrep(): RValue { // short forms of R 3.5 and later: 1, 2, … n; numbers that became text; a vector with notes on its order
    const name = cells(int())[0]?.[1], state = item(), extra = item(), attributes = extra === null ? {} : extra && typeof extra === 'object' && 'list' in extra ? Object.assign(Object.create(null), Object.fromEntries(extra.list.map((v, i) => [(vector(extra.attributes.names).values as string[])[i], v]))) as Record<string, RValue> : damaged();
    const first = () => (state && typeof state === 'object' && 'list' in state ? vector(state.list[0]) : damaged());
    if (name === 'compact_intseq' || name === 'compact_realseq') {
      const [n, from, by] = vector(state).values as Float64Array;
      if (!(n >= 0 && n <= 1e8)) damaged();
      const values = name === 'compact_intseq' ? new Int32Array(n) : new Float64Array(n);
      for (let i = 0; i < n; i++) values[i] = from + i * by;
      return { values, attributes };
    }
    if (name === 'deferred_string') {
      const x = first().values as ArrayLike<number>;
      return { values: Array.from(x, (v) => (v === NA_INT || Number.isNaN(v) ? null : Number.isInteger(v) && (x instanceof Int32Array || Math.abs(v) < 1e5) ? String(v) : damaged())), attributes };
    }
    if (typeof name === 'string' && /^wrap_(real|integer|logical|string)$/.test(name)) return { ...first(), attributes };
    throw new Error(`An R object in the form ${String(name)} is not supported.`);
  }
  function item(flags = int()): RValue {
    const type = flags & 255, attributes = () => (flags & 0x200 ? pairs(int()) : {});
    if (++depth > 50) throw new Error('The .rda file is nested too deeply.');
    try {
      switch (type) {
        case 254: case 0: return null;
        case 1: case 255: { const s = symbol(flags); return s === '\u0001NULL\u0001' ? null : s; } // an empty slot of an S4 object
        case 2: { const all = cells(flags); return { list: all.map((c) => c[1]), attributes: { names: { values: all.map((c) => c[0]), attributes: {} } } }; }
        case 10: case 13: { const n = length(4), values = new Int32Array(n); for (let i = 0; i < n; i++) values[i] = int(); return { values, attributes: attributes() }; }
        case 14: { const n = length(8), values = new Float64Array(n); for (let i = 0; i < n; i++, at += 8) values[i] = view.getFloat64(at); return { values, attributes: attributes() }; }
        case 16: { const n = length(4), values = new Array<string | null>(n); for (let i = 0; i < n; i++) values[i] = chars(int()); return { values, attributes: attributes() }; }
        case 19: { const n = length(4), list = new Array<RValue>(n); for (let i = 0; i < n; i++) list[i] = item(); return { list, attributes: attributes() }; }
        case 25: return { slots: attributes() };
        case 238: return altrep();
        default: throw new Error(`R objects of type ${type} are not read.`);
      }
    } finally { depth--; }
  }
  try {
    at += 12; // format version, version of R that wrote it, oldest version that reads it
    if (head[3] === '3') { const n = int(); at += n; } // the name of the encoding
    return pairs(int());
  } catch (e) { if (e instanceof RangeError) damaged(); throw e; } // read past the end
}

// --- the usual shapes of R data, as plain arrays

const list = (x: RValue | undefined): RList => { if (x && typeof x === 'object' && 'list' in x) return x; throw new Error('The R object is not a list.'); };
export const textOf = (x: RValue | undefined): string[] => { if (x && typeof x === 'object' && 'values' in x && Array.isArray(x.values)) return x.values.map((v) => v ?? ''); throw new Error('The R object is not text.'); };
/** R writes a double with up to 15 significant digits. */
const number = (v: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(15))) : '');
/** as.character() of a column: the levels of a factor, TRUE and FALSE left as 1 and 0, '' for a missing value. */
export function asText(x: RValue | undefined): string[] {
  if (!x || typeof x === 'string' || !('values' in x)) throw new Error('The R object is not a vector.');
  if (Array.isArray(x.values)) return x.values.map((v) => v ?? '');
  const levels = x.attributes.levels ? textOf(x.attributes.levels) : null;
  return Array.from(x.values as ArrayLike<number>, (v) => (v === NA_INT || Number.isNaN(v) ? '' : levels ? levels[v - 1] : number(v)));
}
/** A named element of a list, or a column of a data frame. */
export const element = (x: RValue | undefined, name: string): RValue => {
  const l = list(x), i = textOf(l.attributes.names).indexOf(name);
  if (i < 0) throw new Error(`The R object has no element ${name}.`);
  return l.list[i];
};
/** Row names of a data frame; R keeps 1..n in a short form, which no file here needs. */
export const rowNames = (x: RValue | undefined) => textOf(list(x).attributes['row.names']);
export function slot(x: RValue | undefined, name: string): RValue {
  if (!x || typeof x === 'string' || !('slots' in x) || !(name in x.slots)) throw new Error(`The R object has no slot ${name}.`);
  return x.slots[name];
}
/** A matrix with its names; R keeps the values column by column. */
export function matrix(x: RValue | undefined): { rows: string[]; columns: string[]; at: (i: number, j: number) => number | string | null } {
  if (!x || typeof x === 'string' || !('values' in x) || !x.attributes.dim) throw new Error('The R object is not a matrix.');
  const { values, attributes } = x, [n, m] = (attributes.dim as RVector).values as Int32Array, [rows, columns] = list(attributes.dimnames).list.map(textOf);
  if (n * m !== values.length || rows.length !== n || columns.length !== m) throw new Error('The matrix and its names do not fit together.');
  return { rows, columns, at: (i, j) => values[i + j * n] };
}

/** The matrix of a study: one column per sample, rows named by lineage. */
export function readMatrix(file: Uint8Array) {
  const [name, x] = Object.entries(readRda(bunzip2(file)))[0];
  if (!x || typeof x === 'string' || !('values' in x) || !(x.values instanceof Float64Array)) throw new Error('The file has no matrix of numbers.');
  const dim = x.attributes.dim as RVector, [rows, columns] = (x.attributes.dimnames as RList).list as RVector[];
  const [n, m] = dim.values as Int32Array;
  if (n * m !== x.values.length || rows.values.length !== n || columns.values.length !== m) throw new Error('The matrix and its names do not fit together.');
  return { name, rows: rows.values as string[], columns: columns.values as string[], values: x.values };
}
