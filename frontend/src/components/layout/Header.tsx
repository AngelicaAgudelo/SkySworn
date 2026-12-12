import logoUrl from '@brand/logo/logo-horizontal.png';

export const BRAND_TAGLINE = 'Every journey, a promise.';

/** Encabezado con el logotipo oficial (desde docs/brand) y el lema de marca. */
export function Header() {
  return (
    <header className="border-b border-sw-border bg-sw-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
        <a href="/" className="inline-flex items-center rounded-sw-sm">
          <img src={logoUrl} alt="SkySworn" className="h-9 w-auto sm:h-10" />
        </a>
        <p className="font-heading text-sm italic text-sw-muted">{BRAND_TAGLINE}</p>
      </div>
    </header>
  );
}
