export type ButtonVariant = 'primary' | 'secondary';

// White on coral is 3.2:1: primary labels use the WCAG "large text" size (≥ 18.66 px bold),
// and hover lifts the button instead of switching to orange (2.6:1).
const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'border border-transparent bg-sw-coral text-[1.1875rem] font-bold text-sw-white shadow-sw-cta hover:-translate-y-px disabled:translate-y-0 disabled:border-sw-border disabled:bg-sw-ivory disabled:text-sw-muted disabled:shadow-none',
  secondary:
    'border border-sw-border bg-sw-white font-semibold text-sw-charcoal hover:border-sw-peach hover:bg-sw-ivory disabled:opacity-50',
};

/** The button look, for a link that leads somewhere instead of acting. */
export function buttonClassName(variant: ButtonVariant = 'primary', className = ''): string {
  return `group inline-flex items-center justify-center gap-2 rounded-sw-md px-5 py-2.5 font-heading leading-6 transition disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`;
}

/** An underlined text link, for ways back such as "Volver a la búsqueda". */
export const TEXT_LINK_CLASS =
  'rounded-sw-sm font-heading font-semibold text-sw-charcoal underline decoration-sw-coral decoration-2 underline-offset-4 hover:decoration-sw-red';
