// The report: pinned figures with captions, an auto-written methods paragraph that covers exactly these analyses,
// and numbered references. Exports a self-contained HTML file or a multi-page vector PDF.
import { useEffect, useState } from 'react';
import type { Ctx } from '../../app/context';
import { download } from '../../lib/io/export';
import { methodsFor, reportStore, type ReportItem } from '../../lib/io/report';
import { TaskProgress, esc } from '../../ui';

function useReport(): ReportItem[] {
  const [items, setItems] = useState(reportStore.get());
  useEffect(() => reportStore.subscribe(() => setItems(reportStore.get())), []);
  return items;
}

export default function Report({ ctx }: { ctx: Ctx }) {
  const items = useReport();
  const { ds, proc, st } = ctx;
  const [title, setTitle] = useState(`${ds.name}: analysis report`);
  const [pdfBusy, setPdfBusy] = useState<number | null>(null);
  const m = methodsFor(items.map((i) => i.name), { ds, proc, st });
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

  const html = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:15px/1.55 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#0f172a;max-width:900px;margin:40px auto;padding:0 20px}h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 6px}.muted{color:#64748b;font-size:13px}figure{margin:24px 0;page-break-inside:avoid}figure svg{max-width:100%;height:auto}figcaption{font-size:13px;color:#334155;margin-top:6px}ol{font-size:13px;padding-left:22px}</style></head><body>
<h1>${esc(title)}</h1><div class="muted">Generated with MADAME on ${esc(date)} · ${proc.samples.length} samples · ${proc.taxa.length} ${esc(st.rank.toLowerCase())}-level taxa</div>
<h2>Methods</h2><p>${esc(m.text)}</p>
<h2>Results</h2>${items.map((it, k) => `<figure>${it.svg.replace(/^<\?xml[^>]*>\s*/, '')}<figcaption><b>Figure ${k + 1}. ${esc(it.title)}.</b> ${esc(it.caption)}</figcaption></figure>`).join('\n')}
<h2>References</h2><ol>${m.refs.map((r) => `<li>${esc(r)}</li>`).join('')}</ol></body></html>`;

  const pdf = async () => {
    setPdfBusy(0);
    try {
      const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
      const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 48;
      const text = (s: string, size: number, y: number, bold = false) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); const lines = doc.splitTextToSize(s, W - 2 * M); doc.text(lines, M, y); return y + lines.length * size * 1.3; };
      let y = M;
      y = text(title, 18, y, true);
      y = text(`Generated with MADAME on ${date} · ${proc.samples.length} samples · ${proc.taxa.length} taxa`, 9, y + 4);
      y = text('Methods', 13, y + 14, true);
      y = text(m.text, 10, y + 2);
      for (const [k, it] of items.entries()) {
        setPdfBusy(k / Math.max(1, items.length));
        doc.addPage();
        const el = new DOMParser().parseFromString(it.svg, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
        const w = Number(el.getAttribute('width')) || 600, h = Number(el.getAttribute('height')) || 400;
        const scale = Math.min((W - 2 * M) / w, (H - 2 * M - 120) / h);
        const holder = document.createElement('div');
        holder.style.cssText = 'position:fixed;left:-99999px;top:0';
        holder.appendChild(el);
        document.body.appendChild(holder);
        try { await svg2pdf(el, doc, { x: M, y: M, width: w * scale, height: h * scale }); } finally { holder.remove(); }
        text(`Figure ${k + 1}. ${it.title}. ${it.caption}`, 9, M + h * scale + 18);
      }
      doc.addPage();
      y = text('References', 13, M, true);
      m.refs.forEach((r, i) => { y = text(`${i + 1}. ${r}`, 9, y + 4); if (y > H - M) { doc.addPage(); y = M; } });
      download('madame_report.pdf', doc.output('blob'));
    } finally { setPdfBusy(null); }
  };

  return (
    <>
      <div className="card">
        <h2>Report</h2>
        <p className="lede">Click <b>＋ Report</b> on any figure to add it here (as a vector graphic with its caption). MADAME writes the methods paragraph for exactly the analyses in the report and lists the references to cite. Export a self-contained HTML file (opens anywhere, figures stay vector) or a PDF. The report is kept for this browser session.</p>
        <div className="row" style={{ alignItems: 'center' }}>
          <input className="input" style={{ flex: 1, minWidth: 220 }} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Report title" />
          <button className="btn primary" disabled={!items.length} onClick={() => download('madame_report.html', html(), 'text/html')}>Download HTML</button>
          {pdfBusy !== null ? <TaskProgress label="Building the PDF" progress={pdfBusy} /> : <button className="btn" disabled={!items.length} onClick={pdf}>Download PDF</button>}
          <button className="btn small" disabled={!items.length} onClick={() => reportStore.clear()}>Clear</button>
        </div>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Methods</h3>
        <p style={{ whiteSpace: 'pre-wrap' }}>{m.text}</p>
        <button className="btn small" onClick={() => navigator.clipboard?.writeText(`${m.text}\n\nReferences\n${m.refs.map((r, i) => `${i + 1}. ${r}`).join('\n')}`)}>Copy methods and references</button>
      </div>
      {items.length === 0 ? <div className="card"><p className="muted">No figures yet: open any view and click <b>＋ Report</b> next to a figure's Export button.</p></div> : items.map((it, k) => (
        <div className="card" key={it.id}>
          <div className="figure-head">
            <div><h2>Figure {k + 1}. {it.title}</h2><p className="lede" style={{ margin: 0 }}>{it.caption}</p></div>
            <div className="figure-tools">
              <button className="btn small" disabled={k === 0} onClick={() => reportStore.move(it.id, -1)} aria-label="Move up">↑</button>
              <button className="btn small" disabled={k === items.length - 1} onClick={() => reportStore.move(it.id, 1)} aria-label="Move down">↓</button>
              <button className="btn small" onClick={() => ctx.goto(it.view as Parameters<typeof ctx.goto>[0])}>Open view</button>
              <button className="btn small" onClick={() => reportStore.remove(it.id)}>Remove</button>
            </div>
          </div>
          <img alt={it.title} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(it.svg)}`} style={{ maxWidth: '100%', background: '#fff', borderRadius: 8 }} />
        </div>
      ))}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>References</h3>
        <ol className="small">{m.refs.map((r) => <li key={r}>{r}</li>)}</ol>
      </div>
    </>
  );
}
