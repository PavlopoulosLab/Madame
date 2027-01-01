// Click a column header of any data table (table.data) to sort its rows; click again to reverse, a third time to
// restore the original order. Values are read as numbers when most cells of the column are numbers (thousands
// separators, %, scientific notation, "× 10^n", "< 1e-16", "> 2000", "↓ -2.1", "×2.5", a typeset minus and leading numbers such as
// "12 kb" are understood), otherwise as text (natural order). Empty cells, "—" and "no estimate" go last. The sort is kept when the table re-renders.
// Tables that sort themselves carry data-nosort; rows with data-pin stay on top (e.g. a total row).

const NA = /^(|—|–|-|n\/a|na|nan|no estimate|not (available|assessed)|unavailable|needs \d+ studies)$/i;

// one comma that cannot separate thousands
const DECIMAL_COMMA = /^[-+]?(0\d*,\d+|\d+,(\d{1,2}|\d{4,}))(?![\d,.])/;
/** The column writes its numbers with a decimal comma, so 1,234 is one there and not a thousand. */
const commaDecimals = (texts: string[]) => texts.some((t) => DECIMAL_COMMA.test(t.trim()));

export function cellValue(text: string, comma = false): number {
  let t = text.trim().replace(/\s+/g, ' ').replace(/\u2212/g, '-').replace(/^[↑↓▲▼×] ?(?=[-+<≤>≥]? ?[\d.])/, '');
  if (NA.test(t)) return NaN;
  const bound = t.match(/^([<≤>≥])\s*(.*)$/); // "< 1e-16": just below the bound, "> 2000": just above it
  if (bound) t = bound[2];
  // 1,234 has a thousands separator; 0,5 and 0,125 have a decimal comma, as in an uploaded metadata table
  t = !comma && /^[-+]?[1-9]\d{0,2}(,\d{3})+(?![\d,])/.test(t) ? t.replace(/,(?=\d{3}\b)/g, '') : t.replace(/^([-+]?\d*),(\d+)(?![\d,])/, '$1.$2');
  const pow = t.match(/^([-+]?\d*\.?\d+)\s*[×x]\s*10\^?\s*([-+]?\d+)/);
  let v = pow ? Number(pow[1]) * 10 ** Number(pow[2]) : NaN;
  if (!pow) { const m = t.match(/^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)/i); if (m) v = Number(m[1]); }
  if (Number.isFinite(v) && bound) v += Math.abs(v) * ('<≤'.includes(bound[1]) ? -0.001 : 0.001);
  return v;
}

type State = { col: number; dir: 1 | -1; first: 1 | -1 };
const states = new WeakMap<HTMLTableElement, State>();
const original = new WeakMap<HTMLTableRowElement, number>();

function rowsOf(table: HTMLTableElement) {
  const body = table.tBodies[0];
  return body ? (Array.from(body.rows) as HTMLTableRowElement[]) : [];
}

const isNumeric = (texts: string[]) => {
  const filled = texts.filter((t) => !NA.test(t.trim()));
  return filled.length > 0 && filled.filter((t) => Number.isFinite(cellValue(t))).length >= filled.length * 0.7;
};

function sortTable(table: HTMLTableElement) {
  const st = states.get(table);
  const body = table.tBodies[0];
  if (!st || !body) return;
  const rows = rowsOf(table);
  rows.forEach((r, i) => { if (!original.has(r)) original.set(r, i); });
  const pinned = rows.filter((r) => r.hasAttribute('data-pin'));
  const rest = rows.filter((r) => !r.hasAttribute('data-pin'));
  const text = (r: HTMLTableRowElement) => r.cells[st.col]?.textContent ?? '';
  const texts = rest.map(text), comma = commaDecimals(texts);
  const nums = texts.map((t) => cellValue(t, comma));
  const numeric = isNumeric(texts);
  const natural = (x: string, y: string) => x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' });
  const idx = rest.map((r, i) => i);
  idx.sort((a, b) => {
    if (numeric) {
      const x = nums[a], y = nums[b];
      if (!Number.isFinite(x) && !Number.isFinite(y)) return original.get(rest[a])! - original.get(rest[b])!;
      if (!Number.isFinite(x)) return 1;
      if (!Number.isFinite(y)) return -1;
      // equal leading numbers are ordered by what follows: 2021-03-04 and 2021-11-30, 16S_2 and 16S_10
      return (x - y) * st.dir || natural(text(rest[a]).trim(), text(rest[b]).trim()) * st.dir || original.get(rest[a])! - original.get(rest[b])!;
    }
    const x = text(rest[a]).trim(), y = text(rest[b]).trim();
    if (NA.test(x) !== NA.test(y)) return NA.test(x) ? 1 : -1;
    return (NA.test(x) ? 0 : natural(x, y) * st.dir) || original.get(rest[a])! - original.get(rest[b])!;
  });
  const want = [...pinned, ...idx.map((i) => rest[i])];
  if (want.every((r, i) => rows[i] === r)) return; // already in order: no DOM changes (keeps the observer quiet)
  want.forEach((r) => body.appendChild(r));
}

function restore(table: HTMLTableElement) {
  const body = table.tBodies[0];
  if (!body) return;
  rowsOf(table).sort((a, b) => (original.get(a) ?? 0) - (original.get(b) ?? 0)).forEach((r) => body.appendChild(r));
}

function mark(table: HTMLTableElement) {
  const st = states.get(table);
  table.querySelectorAll<HTMLTableCellElement>('thead th').forEach((th, i) => {
    th.classList.toggle('sort-asc', !!st && st.col === i && st.dir === 1);
    th.classList.toggle('sort-desc', !!st && st.col === i && st.dir === -1);
    if (table.hasAttribute('data-nosort')) th.removeAttribute('aria-sort');
    else th.setAttribute('aria-sort', st && st.col === i ? (st.dir === 1 ? 'ascending' : 'descending') : 'none');
  });
}

let installed = false;
export function installSortableTables() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const activate = (th: HTMLTableCellElement) => {
    const table = th.closest('table') as HTMLTableElement;
    if (table.hasAttribute('data-nosort') || th.hasAttribute('data-nosort')) return;
    const col = Array.from(th.parentElement!.children).indexOf(th);
    if (rowsOf(table).length < 2) return;
    const st = states.get(table);
    if (st?.col === col && st.dir !== st.first) { states.delete(table); restore(table); }
    else {
      // numbers sort largest first on the first click (what one usually wants); text A→Z
      const numeric = isNumeric(rowsOf(table).map((r) => r.cells[col]?.textContent ?? ''));
      const first: 1 | -1 = st?.col === col ? st.first : numeric ? -1 : 1;
      states.set(table, { col, first, dir: st?.col === col ? (-st.dir as 1 | -1) : first });
      sortTable(table);
    }
    mark(table);
  };
  document.addEventListener('click', (e) => {
    const th = (e.target as Element)?.closest?.('table.data thead th') as HTMLTableCellElement | null;
    if (!th || (e.target as Element).closest('input, button, select, a')) return;
    activate(th);
  });
  // keyboard: headers are focusable; Enter or Space sorts
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const th = e.target as HTMLElement;
    if (th?.tagName !== 'TH' || !th.closest('table.data thead')) return;
    e.preventDefault();
    activate(th as HTMLTableCellElement);
  });
  const TITLE = 'Sort by this column';
  const focusable = () => {
    document.querySelectorAll<HTMLTableCellElement>('table.data:not([data-nosort]) thead th:not([tabindex]):not([data-nosort])').forEach((th) => { th.tabIndex = 0; th.dataset.sorts = ''; th.setAttribute('aria-sort', 'none'); th.title ||= TITLE; });
    // a long table shows its first rows only again: it cannot be sorted now, and does not say so
    document.querySelectorAll<HTMLTableCellElement>('table.data[data-nosort] thead th[data-sorts]').forEach((th) => { delete th.dataset.sorts; th.removeAttribute('tabindex'); th.removeAttribute('aria-sort'); if (th.title === TITLE) th.removeAttribute('title'); });
  };
  let raf2 = 0;
  new MutationObserver(() => { cancelAnimationFrame(raf2); raf2 = requestAnimationFrame(focusable); }).observe(document.body, { childList: true, subtree: true });
  // keep the order when React re-renders a sorted table (new rows, changed values)
  let raf = 0;
  const pending = new Set<HTMLTableElement>();
  new MutationObserver((muts) => {
    for (const m of muts) { const t = (m.target as Element).closest?.('table.data') as HTMLTableElement | null; if (t && states.has(t)) pending.add(t); }
    if (!pending.size) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { pending.forEach((t) => {
      if (!t.isConnected) return;
      if (t.hasAttribute('data-nosort')) { states.delete(t); restore(t); } else sortTable(t);
      mark(t);
    }); pending.clear(); });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
