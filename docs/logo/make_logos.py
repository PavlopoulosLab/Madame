"""Writes every version of the MADAME logo from docs/logo/madame.svg: python3 docs/logo/make_logos.py

The lens is transparent, so the drawing has two sets of colours: one for light and one for dark backgrounds.
Each colour has a contrast of at least 3:1 with the backgrounds it is used on (checked below)."""
import re
from pathlib import Path

HERE = Path(__file__).parent
PUBLIC = HERE.parent.parent / 'app/public'
# class: (on light, on dark)
COLOURS = {
    'rim': ('#004c49', '#5eead4'), 'accent': ('#004c49', '#5eead4'), 'ink': ('#262626', '#f8fafc'),
    'deep': ('#005852', '#b5f5ea'), 'teal': ('#00918b', '#14c4bb'), 'coral': ('#e5483a', '#ff7d70'), 'gold': ('#b67a00', '#f2b632'),
}
STROKED = {'rim'}
GROUNDS = (('#ffffff', '#eef4f3'), ('#162524', '#0f1b1a', '#0d1117', '#004c49', '#003634'))  # app and GitHub pages, header


def luminance(colour):
    c = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def contrast(a, b):
    hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


for name, pair in COLOURS.items():
    for colour, grounds in zip(pair, GROUNDS):
        for ground in grounds:
            assert contrast(colour, ground) >= 3, (name, colour, ground, round(contrast(colour, ground), 2))


def css(theme):
    return ''.join(f'.{k}{{{"stroke" if k in STROKED else "fill"}:{v[theme]}}}.{k}-line{{stroke:{v[theme]}}}' for k, v in COLOURS.items())


def fixed(svg, theme):
    """colours written into the shapes: the version for one background"""
    svg = re.sub(r'<style>.*?</style>\n', '', svg)
    def attributes(m):
        return ' '.join(f'{"stroke" if c.endswith("-line") or c in STROKED else "fill"}="{COLOURS[c.removesuffix("-line")][theme]}"' for c in m[1].split())
    return re.sub(r'class="([^"]+)"', attributes, svg)


master = (HERE / 'madame.svg').read_text()
master = re.sub(r'<style>.*?</style>', f'<style>{css(0)}@media(prefers-color-scheme:dark){{{css(1)}}}</style>', master)
mark = re.sub(r'<g transform="translate\(493 119\)".*?</g>\n', '', master, flags=re.S).replace('viewBox="-2 -2 1600 442"', 'viewBox="-2 -2 442 442"')
(HERE / 'madame.svg').write_text(master)
for path, svg in {
    HERE / 'madame-mark.svg': mark, PUBLIC / 'favicon.svg': mark,
    HERE / 'madame-light.svg': fixed(master, 0), HERE / 'madame-dark.svg': fixed(master, 1),
    PUBLIC / 'madame-light.svg': fixed(master, 0), PUBLIC / 'madame-dark.svg': fixed(master, 1),
    PUBLIC / 'madame-symbol-light.svg': fixed(mark, 0), PUBLIC / 'madame-symbol.svg': fixed(mark, 1),
}.items():
    path.write_text(svg)
