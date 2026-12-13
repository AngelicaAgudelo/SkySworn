import lockIcon from '@brand/icons/lock.svg';
import seatIcon from '@brand/icons/seat.svg';

const ICONS = { lock: lockIcon, seat: seatIcon } as const;

export type BrandIconName = keyof typeof ICONS;

/** Line icons from docs/brand painted with currentColor through a CSS mask. */
export function BrandIcon({
  name,
  className = 'h-5 w-5',
}: {
  name: BrandIconName;
  className?: string;
}) {
  const mask = `url("${ICONS[name]}") center / contain no-repeat`;
  return (
    <span
      aria-hidden="true"
      data-testid={`icon-${name}`}
      className={`inline-block shrink-0 bg-current ${className}`}
      style={{ mask, WebkitMask: mask }}
    />
  );
}
