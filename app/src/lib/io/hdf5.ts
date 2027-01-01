// A small reader for HDF5, as far as BIOM 2.1 tables need it, written from the HDF5 File Format Specification 3.0: superblocks
// 0 to 3, object headers 1 and 2, groups kept as symbol tables or as links, arrays kept in one piece or in chunks (B-tree 1)
// with deflate and shuffle, whole numbers, IEEE floats, and strings of fixed or variable length. Everything else is named
// in a message, never guessed. Reads outside the file, and blocks without their signature, count as damage.
import { unzlibSync } from 'fflate';
import { isHdf5 } from '../core/files';

export class Hdf5Error extends Error { constructor(message: string) { super(message); this.name = 'Hdf5Error'; } }
const damaged = (what: string) => new Hdf5Error(`The file is damaged or incomplete (${what}). Download or export it again.`);
const unsupported = (what: string) => new Hdf5Error(`The file uses a part of the HDF5 format that MADAME does not read (${what}). Convert it with \`biom convert -i table.biom -o table.json --to-json\`.`);

/** An array of any shape; the last index moves fastest. */
export interface H5Array { shape: number[]; values: ArrayLike<number> | string[] }

const NOWHERE = -1; // the "undefined address": nothing was written there
const MAX_ITEMS = 1e8; // of one array, so that a short file cannot ask for all memory

interface Message { type: number; at: number; size: number; shared: boolean }
interface Type { kind: 'int' | 'float' | 'text' | 'pointer'; size: number; big: boolean; signed: boolean }
interface Filter { id: number; values: number[] }

const bytesFor = (max: number) => Math.floor(Math.log2(max) / 8) + 1;

export class Hdf5 {
  private v: DataView;
  private o = 8; // bytes of an address
  private l = 8; // bytes of a length
  private root: number;
  private heaps = new Map<number, Map<number, [at: number, size: number]>>();
  private steps = 0;

  constructor(private b: Uint8Array) {
    this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (!isHdf5(b)) throw damaged('its first bytes are not those of HDF5');
    this.root = this.safely(() => this.superblock());
  }

  /** names inside a group; none when there is no such group */
  children(path: string): string[] { return this.safely(() => { const at = this.find(path); return at === undefined ? [] : [...this.links(at).keys()]; }); }

  /** an array, or undefined when there is none at this place */
  read(path: string): H5Array | undefined {
    return this.safely(() => { const at = this.find(path); return at === undefined ? undefined : this.array(this.messages(at), path); });
  }

  private safely<T>(work: () => T): T {
    try { return work(); } catch (e) {
      if (e instanceof Hdf5Error) throw e;
      throw damaged(e instanceof RangeError ? 'it ends too early, or an address points outside it' : (e as Error).message);
    }
  }

  // ---------- small parts ----------
  private sized(at: number, size: number): number {
    if (size === 8) { const hi = this.v.getUint32(at + 4, true), lo = this.v.getUint32(at, true); return hi === 0xffffffff && lo === 0xffffffff ? NOWHERE : hi * 2 ** 32 + lo; }
    if (size === 4) { const x = this.v.getUint32(at, true); return x === 0xffffffff ? NOWHERE : x; }
    let x = 0;
    for (let i = size - 1; i >= 0; i--) x = x * 256 + this.v.getUint8(at + i);
    return x;
  }
  private addr(at: number) { return this.sized(at, this.o); }
  private len(at: number) { return this.sized(at, this.l); }
  private take(at: number, size: number): Uint8Array {
    if (at < 0 || size < 0 || at + size > this.b.length) throw new RangeError();
    return this.b.subarray(at, at + size);
  }
  /** checks the four letters that open a block; a file whose blocks point in a circle stops here */
  private block(at: number, sign: string) {
    if (++this.steps > 5e6) throw damaged('its parts refer to each other in a circle');
    for (let i = 0; i < 4; i++) if (this.v.getUint8(at + i) !== sign.charCodeAt(i)) throw damaged(`the block ${sign} is missing`);
  }
  private text(at: number, size: number) { return decode(this.take(at, size)); }
  private textUntilZero(at: number) { const end = this.b.indexOf(0, at); if (at < 0 || end < 0) throw new RangeError(); return this.text(at, end - at); }

  private superblock(): number {
    const version = this.b[8], old = version < 2;
    if (version > 3) throw unsupported(`superblock ${version}`);
    [this.o, this.l] = old ? [this.b[13], this.b[14]] : [this.b[9], this.b[10]];
    for (const n of [this.o, this.l]) if (n !== 4 && n !== 8) throw unsupported(`addresses of ${n} bytes`);
    const first = old ? (version ? 28 : 24) : 12;
    if (this.addr(first) !== 0) throw unsupported('data in front of the table');
    const end = this.addr(first + 2 * this.o);
    if (end > this.b.length) throw damaged(`it should have ${end.toLocaleString('en')} bytes, but has ${this.b.length.toLocaleString('en')}`);
    return this.addr(first + (old ? 5 : 3) * this.o); // in old files the second part of the entry of the root group
  }

  // ---------- object headers ----------
  private messages(at: number): Message[] {
    const out: Message[] = [], v2 = this.v.getUint8(at) === 0x4f; // the O of OHDR
    let flags = 0, start: number, size: number, left = Infinity;
    if (v2) {
      this.block(at, 'OHDR');
      flags = this.v.getUint8(at + 5);
      const width = 1 << (flags & 3);
      start = at + 6 + (flags & 0x20 ? 16 : 0) + (flags & 0x10 ? 4 : 0);
      size = this.sized(start, width);
      start += width;
    } else {
      if (this.v.getUint8(at) !== 1) throw damaged('an object header is missing');
      left = this.v.getUint16(at + 2, true);
      size = this.v.getUint32(at + 8, true);
      start = at + 16;
    }
    const head = v2 ? (flags & 4 ? 6 : 4) : 8, parts: [number, number][] = [[start, size]];
    for (let p = 0; p < parts.length; p++) {
      if (p > 1000) throw damaged('its parts refer to each other in a circle');
      const [from, length] = parts[p];
      this.take(from, length);
      for (let m = from; m + head <= from + length && left-- > 0;) {
        const type = v2 ? this.v.getUint8(m) : this.v.getUint16(m, true), n = this.v.getUint16(m + (v2 ? 1 : 2), true), flag = this.v.getUint8(m + (v2 ? 3 : 4));
        const data = m + head;
        if (data + n > from + length) throw new RangeError();
        if (type === 0x10) { // continued elsewhere
          const next = this.addr(data), all = this.len(data + this.o);
          if (v2) { this.block(next, 'OCHK'); parts.push([next + 4, all - 8]); } else parts.push([next, all]);
        } else out.push({ type, at: data, size: n, shared: !!(flag & 2) });
        m = data + n;
      }
    }
    return out;
  }

  // ---------- groups ----------
  private find(path: string): number | undefined {
    let at: number | undefined = this.root;
    for (const name of path.split('/').filter(Boolean)) { at = this.links(at).get(name); if (at === undefined) break; }
    return at;
  }
  private groups = new Map<number, Map<string, number>>();
  /** name → address of the object header; links to other files and by name are left out */
  private links(at: number): Map<string, number> {
    const known = this.groups.get(at);
    if (known) return known;
    const out = new Map<string, number>();
    for (const m of this.messages(at)) {
      if (m.type === 0x11) this.symbols(this.addr(m.at), this.addr(m.at + this.o), out);
      else if (m.type === 0x06) this.link(m.at, out);
      else if (m.type === 0x02) { // many links are kept in a heap with an index
        const from = m.at + 2 + (this.v.getUint8(m.at + 1) & 1 ? 8 : 0), heap = this.addr(from), index = this.addr(from + this.o);
        if (heap !== NOWHERE && index !== NOWHERE) this.dense(heap, index, out);
      }
    }
    this.groups.set(at, out);
    return out;
  }
  private symbols(tree: number, heap: number, out: Map<string, number>) {
    this.block(heap, 'HEAP');
    const names = this.addr(heap + 8 + 2 * this.l), entry = 2 * this.o + 24;
    for (const node of this.leaves(tree, 0, 0)) {
      this.block(node.child, 'SNOD');
      for (let i = 0, n = this.v.getUint16(node.child + 6, true); i < n; i++) {
        const e = node.child + 8 + i * entry, object = this.addr(e + this.o);
        if (object !== NOWHERE && this.v.getUint32(e + 2 * this.o, true) !== 2) out.set(this.textUntilZero(names + this.addr(e)), object);
      }
    }
  }
  private link(at: number, out: Map<string, number>) {
    const flags = this.v.getUint8(at + 1), width = 1 << (flags & 3);
    if (this.v.getUint8(at) !== 1) throw damaged('a name is missing');
    let p = at + 2;
    const kind = flags & 8 ? this.v.getUint8(p++) : 0;
    p += (flags & 4 ? 8 : 0) + (flags & 0x10 ? 1 : 0);
    const n = this.sized(p, width), name = this.text(p + width, n);
    if (kind === 0) out.set(name, this.addr(p + width + n));
  }

  /** links in a fractal heap; the B-tree of version 2 says which of its objects are in use */
  private dense(heap: number, index: number, out: Map<string, number>) {
    this.block(heap, 'FRHP');
    const { o, l } = this, v = this.v;
    if (v.getUint16(heap + 7, true)) throw unsupported('a compressed list of names');
    const table = heap + 14 + 2 * o + 10 * l; // how the blocks of the heap grow
    const columns = v.getUint16(table, true), first = this.len(table + 2), maxDirect = this.len(table + 2 + l), bits = v.getUint16(table + 2 + 2 * l, true);
    const root = this.addr(table + 6 + 2 * l), rows = v.getUint16(table + 6 + 2 * l + o, true), offsetSize = Math.ceil(bits / 8);
    if (!columns || !first || !maxDirect) throw damaged('a list of names');
    const rowSize = (r: number) => first * 2 ** Math.max(0, r - 1), directRows = Math.log2(maxDirect) - Math.log2(first) + 2;
    /** where byte `at` of the heap is in the file, below an indirect block that starts at byte 0 */
    const locate = (block: number, at: number): number => {
      this.block(block, 'FHIB');
      for (let r = 0, start = 0; r < 64; start += columns * rowSize(r++)) {
        const size = rowSize(r);
        if (at >= start + columns * size) continue;
        const c = Math.floor((at - start) / size), child = this.addr(block + 5 + o + offsetSize + (r * columns + c) * o), inside = at - start - c * size;
        return r < directRows ? child + inside : locate(child, inside);
      }
      throw damaged('a list of names');
    };
    for (const record of this.records(index)) {
      const id = record + 4; // a hash of the name stands before it
      if ((v.getUint8(id) >> 4) & 3) throw unsupported('a very long name');
      const at = this.sized(id + 1, offsetSize);
      this.link(rows ? locate(root, at) : root + at, out);
    }
  }
  /** positions of all records of a B-tree of version 2 */
  private *records(tree: number): Generator<number> {
    this.block(tree, 'BTHD');
    const { o, v } = this, node = v.getUint32(tree + 6, true), size = v.getUint16(tree + 10, true), depth = v.getUint16(tree + 12, true);
    const root = this.addr(tree + 16), inRoot = v.getUint16(tree + 16 + o, true);
    if (!size || node < 64 || depth > 8) throw damaged('an index');
    // how many bytes a node uses to say how many records its children have depends on how many could be there
    const most = [Math.floor((node - 10) / size)], all = [most[0]], count = bytesFor(most[0]);
    const pointer = (level: number) => o + count + (level > 1 ? bytesFor(all[level - 1]) : 0);
    for (let k = 1; k <= depth; k++) { most[k] = Math.floor((node - 10 - pointer(k)) / (size + pointer(k))); all[k] = (most[k] + 1) * all[k - 1] + most[k]; }
    const walk = function* (this: Hdf5, at: number, n: number, level: number): Generator<number> {
      this.block(at, level ? 'BTIN' : 'BTLF');
      for (let i = 0; i < n; i++) yield at + 6 + i * size;
      if (level) for (let i = 0, p = at + 6 + n * size; i <= n; i++, p += pointer(level)) yield* walk.call(this, this.addr(p), this.sized(p + o, count), level - 1);
    };
    if (root !== NOWHERE) yield* walk.call(this, root, inRoot, depth);
  }

  /** children of the lowest nodes of a B-tree of version 1, each with the key before it */
  private *leaves(at: number, type: 0 | 1, keySize: number): Generator<{ key: number; child: number }> {
    if (at === NOWHERE) return;
    this.block(at, 'TREE');
    if (this.v.getUint8(at + 4) !== type) throw damaged('an index');
    const level = this.v.getUint8(at + 5), n = this.v.getUint16(at + 6, true), key = type ? keySize : this.l, first = at + 8 + 2 * this.o;
    for (let i = 0; i < n; i++) {
      const k = first + i * (key + this.o), child = this.addr(k + key);
      if (level) { if (this.v.getUint8(child + 5) !== level - 1) throw damaged('an index'); yield* this.leaves(child, type, keySize); } else yield { key: k, child };
    }
  }

  // ---------- arrays ----------
  private type(at: number): Type {
    const v = this.v, first = v.getUint8(at), kind = first & 15, bits = v.getUint8(at + 1), size = v.getUint32(at + 4, true), big = !!(bits & 1);
    const whole = () => { if (v.getUint16(at + 8, true) || v.getUint16(at + 10, true) !== size * 8) throw unsupported('numbers of an unusual width'); };
    if (kind === 0 && [1, 2, 4, 8].includes(size)) { whole(); return { kind: 'int', size, big, signed: !!(bits & 8) }; }
    if (kind === 1 && (size === 4 || size === 8) && !(bits & 0x40)) { whole(); return { kind: 'float', size, big, signed: true }; }
    if (kind === 3 && size) return { kind: 'text', size, big, signed: false };
    if (kind === 9 && (bits & 15) === 1 && size === 8 + this.o) return { kind: 'pointer', size, big, signed: false };
    throw unsupported(['numbers of an unusual width', 'numbers of an unusual width', 'times', 'strings', 'bit fields', 'opaque data', 'compound data', 'references', 'named values', 'lists of variable length', 'nested arrays'][kind] ?? 'an unknown type of data');
  }
  private filters(at: number): Filter[] {
    const v = this.v, version = v.getUint8(at), n = v.getUint8(at + 1), out: Filter[] = [];
    let p = at + (version === 1 ? 8 : 2);
    for (let i = 0; i < n; i++) {
      const id = v.getUint16(p, true), named = version === 1 || id >= 256, name = named ? v.getUint16(p + 2, true) : 0;
      p += named ? 4 : 2;
      const values = v.getUint16(p + 2, true);
      p += 4 + (version === 1 ? Math.ceil(name / 8) * 8 : name);
      out.push({ id, values: Array.from({ length: values }, (_, k) => v.getUint32(p + 4 * k, true)) });
      p += 4 * values + (version === 1 && values % 2 ? 4 : 0);
    }
    return out;
  }
  private array(messages: Message[], path: string): H5Array {
    const one = (type: number) => {
      const m = messages.find((x) => x.type === type);
      if (m?.shared) throw unsupported('a shared description');
      return m?.at;
    };
    const space = one(0x01), typeAt = one(0x03), layout = one(0x08), pipeline = one(0x0b), fill = one(0x05), v = this.v;
    if (space === undefined || typeAt === undefined || layout === undefined) throw damaged(`${path} is not an array`);
    const second = v.getUint8(space) === 2, rank = v.getUint8(space + 1), dims = space + (second ? 4 : 8);
    if (second && v.getUint8(space + 3) === 2) return { shape: [0], values: [] };
    const shape = Array.from({ length: rank }, (_, i) => this.len(dims + i * this.l)), type = this.type(typeAt), items = shape.reduce((a, b) => a * b, 1);
    if (!(items >= 0 && items * type.size <= MAX_ITEMS * 8)) throw new Hdf5Error(`The array ${path} of this file is too large for MADAME.`);

    const raw = new Uint8Array(items * type.size), version = v.getUint8(layout), how = v.getUint8(layout + 1);
    if (version !== 3 && !(version === 4 && how < 2)) throw unsupported(`layout ${version}`);
    const empty = this.fillOf(fill, type.size);
    if (empty) for (let i = 0; i < raw.length; i += type.size) raw.set(empty, i);
    if (how === 0) raw.set(this.take(layout + 4, Math.min(raw.length, v.getUint16(layout + 2, true))));
    else if (how === 1) { const at = this.addr(layout + 2); if (at !== NOWHERE && raw.length) raw.set(this.take(at, raw.length)); }
    else if (how === 2) this.chunks(layout, shape, type.size, pipeline === undefined ? [] : this.filters(pipeline), raw);
    else throw unsupported('virtual arrays');
    return { shape, values: this.values(raw, items, type) };
  }
  /** the value of places that were never written, when it is not zero */
  private fillOf(at: number | undefined, size: number): Uint8Array | undefined {
    if (at === undefined) return undefined;
    const version = this.v.getUint8(at), flags = this.v.getUint8(at + 1);
    const from = version === 3 ? (flags & 0x20 ? at + 2 : 0) : version < 3 && this.v.getUint8(at + 3) ? at + 4 : 0;
    if (!from || this.v.getUint32(from, true) !== size) return undefined;
    const value = this.take(from + 4, size);
    return value.some(Boolean) ? value : undefined;
  }
  private chunks(layout: number, shape: number[], size: number, filters: Filter[], raw: Uint8Array) {
    const v = this.v, rank = shape.length;
    if (v.getUint8(layout + 2) !== rank + 1 || !rank) throw damaged('the size of its pieces');
    const chunk = shape.map((_, i) => v.getUint32(layout + 3 + this.o + 4 * i, true)), items = chunk.reduce((a, b) => a * b, 1), bytes = items * size;
    if (!items || bytes > 2 ** 31) throw damaged('the size of its pieces');
    const strides = (of: number[]) => of.map((_, i) => of.slice(i + 1).reduce((a, b) => a * b, size)), to = strides(shape), from = strides(chunk);
    for (const { key, child } of this.leaves(this.addr(layout + 3), 1, 8 + 8 * (rank + 1))) {
      const part = unfilter(this.take(child, v.getUint32(key, true)), filters, v.getUint32(key + 4, true), bytes);
      const at = shape.map((_, i) => this.sized(key + 8 + 8 * i, 8));
      if (at.some((x, i) => x < 0 || x >= shape[i] || x % chunk[i])) { if (at.some((x, i) => x % chunk[i])) throw damaged('the place of a piece'); continue; }
      // whole runs along the last index; pieces at the border reach beyond the array
      const run = Math.min(chunk[rank - 1], shape[rank - 1] - at[rank - 1]) * size;
      const copy = (d: number, a: number, b: number) => {
        if (d === rank - 1) { raw.set(part.subarray(b, b + run), a + at[d] * size); return; }
        for (let i = 0; i < chunk[d] && at[d] + i < shape[d]; i++) copy(d + 1, a + (at[d] + i) * to[d], b + i * from[d]);
      };
      copy(0, 0, 0);
    }
  }
  private values(raw: Uint8Array, n: number, t: Type): ArrayLike<number> | string[] {
    if (t.kind === 'text') return Array.from({ length: n }, (_, i) => { const s = raw.subarray(i * t.size, (i + 1) * t.size), end = s.indexOf(0); return decode(end < 0 ? s : s.subarray(0, end)).trimEnd(); });
    const view = new DataView(raw.buffer);
    if (t.kind === 'pointer') return Array.from({ length: n }, (_, i) => this.string(view, i * t.size));
    if (t.big && t.size > 1) for (let i = 0; i < raw.length; i += t.size) raw.subarray(i, i + t.size).reverse();
    const b = raw.buffer as ArrayBuffer;
    if (t.kind === 'float') return t.size === 8 ? new Float64Array(b) : new Float32Array(b);
    if (t.size === 8) {
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) { const x = Number(t.signed ? view.getBigInt64(i * 8, true) : view.getBigUint64(i * 8, true)); if (!Number.isSafeInteger(x)) throw unsupported('numbers above 9 quadrillion'); out[i] = x; }
      return out;
    }
    return t.size === 4 ? new (t.signed ? Int32Array : Uint32Array)(b) : t.size === 2 ? new (t.signed ? Int16Array : Uint16Array)(b) : t.signed ? new Int8Array(b) : raw;
  }

  /** a string of variable length: how long it is, the heap that holds it, and its number there */
  private string(view: DataView, at: number): string {
    const size = view.getUint32(at, true);
    if (!size) return '';
    const heap = view.getUint32(at + 4, true) + (this.o === 8 ? view.getUint32(at + 8, true) * 2 ** 32 : 0), id = view.getUint32(at + 4 + this.o, true);
    let objects = this.heaps.get(heap);
    if (!objects) {
      this.block(heap, 'GCOL');
      objects = new Map();
      const end = heap + this.len(heap + 8);
      for (let p = heap + 8 + this.l; p + 8 + this.l <= end;) {
        const number = this.v.getUint16(p, true), n = this.len(p + 8);
        if (!number) break; // the free space comes last
        objects.set(number, [p + 8 + this.l, n]);
        p += 8 + this.l + Math.ceil(n / 8) * 8;
      }
      this.heaps.set(heap, objects);
    }
    const object = objects.get(id);
    if (!object || object[1] < size) throw damaged('a name is missing');
    return this.text(object[0], size).replace(/\0+$/, '');
  }
}

const decoder = new TextDecoder();
const decode = (b: Uint8Array) => decoder.decode(b);

/** Undoes the filters of a piece, the last one first. `skip` has a bit for each filter that this piece went without. */
function unfilter(data: Uint8Array, filters: Filter[], skip: number, bytes: number): Uint8Array {
  let d = data;
  for (let i = filters.length - 1; i >= 0; i--) {
    if ((skip >>> i) & 1) continue;
    const { id, values } = filters[i];
    if (id === 1) d = inflate(d, bytes);
    else if (id === 2) d = unshuffle(d, values[0] || 1);
    else throw unsupported(id === 32000 ? 'LZF compression' : id === 3 ? 'Fletcher checksums' : `compression number ${id}`);
  }
  if (d.length !== bytes) throw damaged('a piece has the wrong size');
  return d;
}
function inflate(d: Uint8Array, bytes: number): Uint8Array {
  let out: Uint8Array;
  try { out = unzlibSync(d, { out: new Uint8Array(bytes) }); } catch { throw damaged('a piece cannot be decompressed'); }
  // the checksum of zlib (Adler-32), which fflate does not compare
  let a = 1, b = 0;
  for (let i = 0; i < out.length;) { for (const end = Math.min(i + 3800, out.length); i < end; i++) { a += out[i]; b += a; } a %= 65521; b %= 65521; }
  if (new DataView(d.buffer, d.byteOffset + d.length - 4, 4).getUint32(0) !== b * 65536 + a) throw damaged('the checksum of a piece differs');
  return out;
}
/** the bytes of the numbers were sorted by their place inside the number */
function unshuffle(d: Uint8Array, size: number): Uint8Array {
  const n = Math.floor(d.length / size), out = new Uint8Array(d.length);
  for (let k = 0; k < size; k++) for (let i = 0; i < n; i++) out[i * size + k] = d[k * n + i];
  out.set(d.subarray(n * size), n * size);
  return out;
}
