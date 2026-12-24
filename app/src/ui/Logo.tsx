// The header is dark green in both themes, so one version is enough: the full logo, and on phones its symbol alone.
export const Logo = () => (
  <picture className="madame-logo">
    <source media="(max-width: 760px)" srcSet="./madame-symbol.svg" />
    <img src="./madame-dark.svg" alt="MADAME" />
  </picture>
);
