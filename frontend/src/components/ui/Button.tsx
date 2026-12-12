import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary';

const VARIANTS: Record<Variant, string> = {
  // CTA de marca: Coral, hover Naranja (tokens --sw-cta-bg / --sw-cta-bg-hover).
  primary:
    'bg-sw-coral text-sw-white shadow-sw-cta hover:bg-sw-orange disabled:bg-sw-coral disabled:shadow-none',
  secondary:
    'border border-sw-border bg-sw-white text-sw-charcoal hover:border-sw-peach hover:bg-sw-ivory',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export function Button({
  variant = 'primary',
  type = 'button',
  className = '',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-sw-md px-5 py-2.5 font-heading font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}
