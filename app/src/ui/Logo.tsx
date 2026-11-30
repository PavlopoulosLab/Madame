// The MADAME lorgnette mark (from design/logo/02-lorgnette.svg); the handle follows the text colour.
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden>
      <defs><clipPath id="lensclip-app"><circle cx="112" cy="86" r="56" /></clipPath></defs>
      <path d="M72 128 L34 180" stroke="currentColor" strokeWidth="12" strokeLinecap="round" />
      <circle cx="31" cy="184" r="7" fill="none" stroke="currentColor" strokeWidth="5" />
      <g clipPath="url(#lensclip-app)">
        <circle cx="112" cy="86" r="56" fill="#ECFDF5" />
        <rect x="77" y="58" width="30" height="12" rx="6" fill="#10B981" transform="rotate(-30 92 64)" />
        <rect x="117" y="64" width="30" height="12" rx="6" fill="#E11D48" transform="rotate(40 132 70)" />
        <rect x="101" y="106" width="34" height="12" rx="6" fill="#7C3AED" transform="rotate(-10 118 112)" />
        <rect x="73" y="98.5" width="26" height="11" rx="5.5" fill="#F59E0B" transform="rotate(70 86 104)" />
        <circle cx="112" cy="86" r="7" fill="#0F766E" />
        <circle cx="140" cy="98" r="6" fill="#0EA5E9" />
        <circle cx="100" cy="82" r="4" fill="#FB7185" />
        <circle cx="146" cy="118" r="4" fill="#A78BFA" />
        <circle cx="70" cy="86" r="4" fill="#0F766E" />
        <circle cx="120" cy="48" r="4.5" fill="#0F766E" /><circle cx="129" cy="49.6" r="4.5" fill="#0F766E" />
        <circle cx="138" cy="54.4" r="4.5" fill="#0F766E" /><circle cx="147" cy="62.4" r="4.5" fill="#0F766E" />
      </g>
      <circle cx="112" cy="86" r="56" fill="none" stroke="#0F766E" strokeWidth="11" />
      <path d="M80 58 A42 42 0 0 1 106 40" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".9" />
    </svg>
  );
}
