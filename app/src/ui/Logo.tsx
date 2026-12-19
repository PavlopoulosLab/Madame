// Both versions use outlined lettering, independent of installed fonts.
export function Logo({ hero = false }: { hero?: boolean }) {
  return (
    <span className={hero ? 'madame-logo hero-logo' : 'madame-logo'}>
      {!hero && <img className="logo-light" src="./madame-light.svg" alt="MADAME" />}
      <img className="logo-dark" src="./madame-dark.svg" alt="MADAME" />
    </span>
  );
}
