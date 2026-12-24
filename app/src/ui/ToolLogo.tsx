// Logo of an external tool (light/dark variants follow the app theme).
export function ToolLogo({ src, srcDark, alt, h = 16 }: { src: string; srcDark?: string; alt: string; h?: number }) {
  const dark = typeof document !== 'undefined' && (document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && window.matchMedia?.('(prefers-color-scheme: dark)').matches));
  return <img className={dark && !srcDark ? 'tool-logo on-light' : 'tool-logo'} src={dark && srcDark ? srcDark : src} alt={alt} height={h} style={{ height: h, width: 'auto', verticalAlign: 'middle' }} />;
}
