import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary';

// White on coral is 3.2:1: primary labels use the WCAG "large text" size (≥ 18.66 px bold),
// and hover lifts the button instead of switching to orange (2.6:1).
const VARIANTS: Record<Variant, string> = {
  primary:
    'border border-transparent bg-sw-coral text-[1.1875rem] font-bold text-sw-white shadow-sw-cta hover:-translate-y-px disabled:translate-y-0 disabled:border-sw-border disabled:bg-sw-ivory disabled:text-sw-muted disabled:shadow-none',
  secondary:
    'border border-sw-border bg-sw-white font-semibold text-sw-charcoal hover:border-sw-peach hover:bg-sw-ivory disabled:opacity-50',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** A brand kit icon; rendered white on the primary variant. */
  icon?: string;
}

export function Button({
  variant = 'primary',
  type = 'button',
  className = '',
  icon,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`group inline-flex items-center justify-center gap-2 rounded-sw-md px-5 py-2.5 font-heading leading-6 transition disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {icon && (
        <img
          src={icon}
          alt=""
          className={`h-6 w-6 shrink-0 object-contain ${
            variant === 'primary' ? 'brightness-0 invert group-disabled:hidden' : ''
          }`}
        />
      )}
      {children}
    </button>
  );
}
