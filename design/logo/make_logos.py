"""MADAME logo concepts: 200x200 SVG marks, wordmark lockups, PNG previews and a gallery page."""
import math, os, random, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
TEAL, EMER, MINT = "#0F766E", "#10B981", "#6EE7B7"
CORAL, ROSE = "#E11D48", "#FB7185"
VIOLET, LAV = "#7C3AED", "#A78BFA"
AMBER, GOLD = "#F59E0B", "#FCD34D"
SKY, INK, SLATE = "#0EA5E9", "#0F172A", "#475569"
FONT = "Avenir Next, Helvetica Neue, Arial, sans-serif"
TAGLINE = "Microbiome Analysis · Data integration · Annotation · Meta-analysis · Exploration"

def sector(cx, cy, r0, r1, a0, a1, fill):
    """Annular sector, angles in degrees clockwise from 12 o'clock."""
    def pt(r, a):
        t = math.radians(a - 90)
        return cx + r * math.cos(t), cy + r * math.sin(t)
    large = 1 if a1 - a0 > 180 else 0
    (x0, y0), (x1, y1) = pt(r1, a0), pt(r1, a1)
    (x2, y2), (x3, y3) = pt(r0, a1), pt(r0, a0)
    return (f'<path d="M{x0:.2f} {y0:.2f} A{r1} {r1} 0 {large} 1 {x1:.2f} {y1:.2f} '
            f'L{x2:.2f} {y2:.2f} A{r0} {r0} 0 {large} 0 {x3:.2f} {y3:.2f}Z" fill="{fill}"/>')

def rod(x, y, ang, fill, L=30, W=12):
    return f'<rect x="{x-L/2}" y="{y-W/2}" width="{L}" height="{W}" rx="{W/2}" fill="{fill}" transform="rotate({ang} {x} {y})"/>'

logos = []

# 1 Krona rosette ------------------------------------------------------------
phyla = [(0.36, TEAL, [EMER, MINT, "#34D399"]), (0.26, CORAL, [ROSE, "#FDA4AF"]),
         (0.22, VIOLET, [LAV, "#C4B5FD", "#8B5CF6"]), (0.16, AMBER, [GOLD, "#FDE68A"])]
svg, a, gap = "", 0.0, 2.2
random.seed(3)
for frac, col, kids in phyla:
    span = frac * 360
    svg += sector(100, 100, 40, 63, a + gap/2, a + span - gap/2, col)
    k0 = a
    weights = [random.uniform(.6, 1.4) for _ in kids]
    for kc, w in zip(kids, weights):
        ks = span * w / sum(weights)
        svg += sector(100, 100, 66, 84, k0 + gap/2, k0 + ks - gap/2, kc)
        if random.random() < .7:   # third level only on some branches, like Krona
            svg += sector(100, 100, 87, 96, k0 + gap/2, k0 + ks * random.uniform(.45, .95) - gap/2, kc)
        k0 += ks
    a += span
svg += f'<circle cx="100" cy="100" r="36" fill="#fff"/>'
svg += f'<text x="100" y="114" text-anchor="middle" font-family="{FONT}" font-weight="800" font-size="40" fill="{INK}">M</text>'
logos.append(("krona", "Krona rosette", "A zoomable taxonomy (domain → phylum → genus) around the M: composition at a glance.", svg))

# 2 Lorgnette -----------------------------------------------------------------
lens = (112, 86, 56)
inner = (f'<g clip-path="url(#lensclip)">'
         f'<circle cx="{lens[0]}" cy="{lens[1]}" r="{lens[2]}" fill="#ECFDF5"/>'
         + rod(92, 64, -30, EMER) + rod(132, 70, 40, CORAL) + rod(118, 112, -10, VIOLET, 34, 12)
         + rod(86, 104, 70, AMBER, 26, 11)
         + "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}"/>' for x, y, r, c in
                   [(112, 86, 7, TEAL), (140, 98, 6, SKY), (100, 82, 4, ROSE), (146, 118, 4, LAV), (70, 86, 4, TEAL)])
         + "".join(f'<circle cx="{120 + 9*i}" cy="{48 + 1.6*i*i}" r="4.5" fill="{TEAL}"/>' for i in range(4))  # streptococcus chain
         + '</g>')
svg = (f'<defs><clipPath id="lensclip"><circle cx="{lens[0]}" cy="{lens[1]}" r="{lens[2]}"/></clipPath></defs>'
       f'<path d="M72 128 L34 180" stroke="{INK}" stroke-width="10" stroke-linecap="round"/>'
       f'<circle cx="31" cy="184" r="7" fill="none" stroke="{INK}" stroke-width="4"/>'
       + inner +
       f'<circle cx="{lens[0]}" cy="{lens[1]}" r="{lens[2]}" fill="none" stroke="{TEAL}" stroke-width="10"/>'
       f'<path d="M80 58 A42 42 0 0 1 106 40" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".9"/>')
logos.append(("lorgnette", "Madame's lorgnette", "An elegant lorgnette that looks into a community of rods, cocci and chains: the 'Madame' persona.", svg))

# 3 Petri M -------------------------------------------------------------------
random.seed(11)
pal = [TEAL, EMER, CORAL, VIOLET, AMBER, SKY, ROSE]
svg = (f'<circle cx="100" cy="100" r="88" fill="#F0FDFA" stroke="#99F6E4" stroke-width="6"/>'
       f'<circle cx="100" cy="100" r="78" fill="none" stroke="#CCFBF1" stroke-width="2"/>')
M = [(56, 138), (56, 66), (100, 114), (144, 66), (144, 138)]
dots = []
for (x0, y0), (x1, y1) in zip(M, M[1:]):
    n = max(3, int(math.hypot(x1 - x0, y1 - y0) / 12))
    for k in range(n):
        t = k / n
        dots.append((x0 + t * (x1 - x0), y0 + t * (y1 - y0)))
dots.append(M[-1])
for i, (x, y) in enumerate(dots):
    svg += f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{random.uniform(5.2, 8.2):.1f}" fill="{pal[i % len(pal)]}"/>'
for x, y in [(78, 44), (124, 42), (100, 156), (70, 160), (134, 158), (36, 100), (164, 100)]:
    svg += f'<circle cx="{x}" cy="{y}" r="{random.uniform(2.5, 4):.1f}" fill="{random.choice(pal)}" opacity=".55"/>'
logos.append(("petri", "Petri M", "Colonies on an agar plate grow into the letter M.", svg))

# 4 Differential heat tree ------------------------------------------------------
nodes = {"r": (100, 176, 0), "a": (64, 136, .8), "b": (136, 136, -.7), "a1": (40, 96, 1), "a2": (80, 92, .4),
         "b1": (120, 92, -.3), "b2": (160, 96, -1), "a1x": (30, 54, .9), "a1y": (54, 50, .6), "a2x": (86, 46, .2),
         "b1x": (114, 46, -.2), "b2x": (146, 50, -.8), "b2y": (170, 54, -1)}
edges = [("r", "a"), ("r", "b"), ("a", "a1"), ("a", "a2"), ("b", "b1"), ("b", "b2"), ("a1", "a1x"), ("a1", "a1y"),
         ("a2", "a2x"), ("b1", "b1x"), ("b2", "b2x"), ("b2", "b2y")]
def div(v):  # diverging teal (+) ↔ grey ↔ coral (−)
    hi, lo, mid = (15, 118, 110), (225, 29, 72), (203, 213, 225)
    c = hi if v >= 0 else lo
    u = min(1, abs(v))
    return "#%02x%02x%02x" % tuple(int(mid[i] + u * (c[i] - mid[i])) for i in range(3))
size = {"r": 13, "a": 11, "b": 11, "a1": 9, "a2": 8, "b1": 7, "b2": 9}
svg = ""
for p, c in edges:
    (x0, y0, _), (x1, y1, v) = nodes[p], nodes[c]
    svg += f'<line x1="{x0}" y1="{y0}" x2="{x1}" y2="{y1}" stroke="{div(v)}" stroke-width="{4 + 6*abs(v)}" stroke-linecap="round"/>'
for k, (x, y, v) in nodes.items():
    svg += f'<circle cx="{x}" cy="{y}" r="{size.get(k, 6)}" fill="{div(v)}" stroke="#fff" stroke-width="2.5"/>'
logos.append(("heattree", "Heat tree", "A differential heat tree: up in teal, down in coral; comparison and meta-analysis.", svg))

# 5 Integration -------------------------------------------------------------------
svg = ('<g style="mix-blend-mode:multiply">'
       f'<circle cx="78" cy="84" r="50" fill="{TEAL}" opacity=".8"/>'
       f'<circle cx="122" cy="84" r="50" fill="{CORAL}" opacity=".75"/>'
       f'<circle cx="100" cy="122" r="50" fill="{VIOLET}" opacity=".75"/></g>'
       + rod(100, 98, -35, "#fff", 30, 13) + '<circle cx="86" cy="112" r="5" fill="#fff"/><circle cx="116" cy="80" r="4" fill="#fff"/>')
logos.append(("integration", "Integration", "Your data, public data and knowledge overlap; microbes sit at the intersection.", svg))

# 6 App-icon monogram -----------------------------------------------------------
svg = (f'<defs><linearGradient id="mono" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{EMER}"/>'
       f'<stop offset=".55" stop-color="{TEAL}"/><stop offset="1" stop-color="{VIOLET}"/></linearGradient></defs>'
       f'<rect x="6" y="6" width="188" height="188" rx="44" fill="url(#mono)"/>'
       f'<path d="M50 146 V62 L100 116 L150 62 V146" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>'
       f'<circle cx="50" cy="146" r="13" fill="{GOLD}"/><circle cx="150" cy="146" r="13" fill="{ROSE}"/>'
       + rod(150, 36, 30, "#fff", 30, 12) + f'<circle cx="62" cy="34" r="6" fill="#fff" opacity=".8"/><circle cx="76" cy="30" r="4" fill="#fff" opacity=".6"/>')
logos.append(("monogram", "Monogram app icon", "A bold M whose ends are colonies, with a rod bacterium: works as favicon and app icon.", svg))

# ---- write files -----------------------------------------------------------------
def mark(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">{body}</svg>'

def lockup(body, dark=False):
    word, sub = ("#F8FAFC", "#94A3B8") if dark else (INK, SLATE)
    bg = '<rect width="900" height="220" fill="#0B1220"/>' if dark else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 220" width="900" height="220">{bg}'
            f'<g transform="translate(20 20) scale(.9)">{body}</g>'
            f'<text x="226" y="122" font-family="{FONT}" font-weight="800" font-size="92" letter-spacing="6" fill="{word}">'
            f'M<tspan fill="{TEAL if not dark else MINT}">A</tspan>DAME</text>'
            f'<text x="230" y="160" font-family="{FONT}" font-size="17.5" fill="{sub}">{TAGLINE}</text></svg>')

os.makedirs(os.path.join(HERE, "png"), exist_ok=True)
cards = []
for i, (key, title, desc, body) in enumerate(logos, 1):
    files = {f"{i:02d}-{key}.svg": mark(body), f"{i:02d}-{key}-wordmark.svg": lockup(body),
             f"{i:02d}-{key}-wordmark-dark.svg": lockup(body, dark=True)}
    for name, content in files.items():
        p = os.path.join(HERE, name)
        open(p, "w").write(content)
        w = "400" if "wordmark" not in name else "1800"
        subprocess.run(["rsvg-convert", "-w", w, "-o", os.path.join(HERE, "png", name.replace(".svg", ".png")), p], check=True)
    cards.append(f'''<article><h2>{i}. {title}</h2><p>{desc}</p>
<div class="marks"><div class="tile light">{mark(body)}</div><div class="tile dark">{mark(body)}</div><div class="tile small">{mark(body)}{mark(body)}</div></div>
<div class="lock">{lockup(body)}</div><div class="lock">{lockup(body, True)}</div></article>''')

html = f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MADAME logo options</title><style>
body{{margin:0;background:#F8FAFC;color:#0F172A;font-family:{FONT};padding:24px 16px}}
main{{max-width:1000px;margin:0 auto}} h1{{margin:0 0 4px}} .sub{{color:#475569;margin:0 0 24px}}
article{{background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:20px;margin-bottom:20px}}
h2{{margin:0 0 4px;font-size:20px}} article>p{{margin:0 0 14px;color:#475569}}
.marks{{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px}}
.tile{{border-radius:12px;padding:12px;display:flex;gap:10px;align-items:center}} .tile svg{{width:140px;height:140px}}
.light{{background:#F1F5F9}} .dark{{background:#0B1220}} .small{{background:#F1F5F9}} .small svg:first-child{{width:48px;height:48px}} .small svg:last-child{{width:24px;height:24px}}
.lock svg{{width:100%;height:auto;display:block;border-radius:10px;margin-top:8px}}
</style></head><body><main><h1>MADAME logo options</h1>
<p class="sub">{TAGLINE}. Each mark is shown on light and dark, at icon sizes (48 and 24 px), and as a wordmark.</p>
{"".join(cards)}</main></body></html>'''
open(os.path.join(HERE, "gallery.html"), "w").write(html)
print("ok", len(logos))
