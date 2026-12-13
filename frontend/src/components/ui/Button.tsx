import type { ButtonHTMLAttributes } from 'react';
import { buttonClassName, type ButtonVariant } from './buttonStyles';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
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
    <button type={type} className={buttonClassName(variant, className)} {...props}>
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
