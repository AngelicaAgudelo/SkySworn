import type { ReactNode } from 'react';
import { Header } from './Header';

/** Contenedor principal: header de marca + contenido sobre fondo Marfil. */
export function MainLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-sw-ivory text-sw-charcoal">
      <Header />
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
