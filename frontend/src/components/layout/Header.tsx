import logoUrl from '@brand/logo/logo-horizontal.png';
import { Link } from 'react-router-dom';

export const BRAND_TAGLINE = 'Every journey, a promise.';

export function Header() {
  return (
    <header className="border-b border-sw-border bg-sw-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
        <Link to="/" className="inline-flex items-center rounded-sw-sm">
          {/* The PNG artwork sits on a padded transparent canvas (7.4% on the left); cover and the shift crop it. */}
          <img
            src={logoUrl}
            alt="SkySworn"
            className="h-10 w-44 -translate-x-[7.4%] object-cover sm:h-12 sm:w-52"
          />
        </Link>
        <p className="font-heading text-sm italic text-sw-muted">{BRAND_TAGLINE}</p>
      </div>
    </header>
  );
}
