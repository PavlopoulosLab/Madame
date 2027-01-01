// Group names written in the colour of their group. Figure colours are chosen for marks, not for text, so the name gets
// a darker (light theme) or lighter (dark theme) version that can be read: 4.5:1 or better on every card and table row.
// Inside a figure, a label next to its own coloured mark uses var(--ink) instead: the user can give one figure other
// colours, and only marks follow.

/** backgrounds with the least contrast, per theme: --teal-soft (a selected row), then --panel-2 (a pill) */
export const TEXT_BACKGROUNDS = { light: ['#d6efeb', '#f1f6f5'], dark: ['#174541', '#1f3230'] };

/** '#rrggbb' or 'rgb(r,g,b)', the two forms the palettes and scales give */
const channels = (c: string) => (c[0] === '#' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g)!.slice(0, 3).map(Number));
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast of two colours, 1 to 21 */
export const contrast = (a: number[], b: number[]) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** dark ink or white, whichever can be read better on a coloured mark */
export const inkOn = (fill: string) => (contrast(channels(fill), [15, 23, 42]) >= contrast(channels(fill), [255, 255, 255]) ? '#0F172A' : '#fff');

/** the colour, moved towards black or white in small steps until it can be read on these backgrounds */
export function readable(color: string, backgrounds: string[], towards: 0 | 255): string {
  const from = channels(color), on = backgrounds.map(channels);
  let rgb = from;
  for (let t = 0; t < 1 && on.some((b) => contrast(rgb, b) < 4.5); t += 0.04) rgb = from.map((v) => Math.round(v + (towards - v) * (t + 0.04)));
  return '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** CSS text colour for a group's colour (a theme colour such as var(--ink) is returned as it is). Browsers without
 * light-dark() ignore the value and keep the normal ink. */
export const groupText = (color: string) => (color.startsWith('var(') ? color
  : `light-dark(${readable(color, TEXT_BACKGROUNDS.light, 0)}, ${readable(color, TEXT_BACKGROUNDS.dark, 255)})`);
