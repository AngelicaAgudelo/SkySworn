/** One height for every control in a form row: selects, inputs, steppers and icon buttons. */
export const FIELD_HEIGHT_CLASS = 'h-[2.875rem]';

export const FIELD_CONTROL_CLASS = `${FIELD_HEIGHT_CLASS} w-full rounded-sw-sm border bg-sw-white px-3 py-2.5 text-sw-charcoal outline-none transition-colors focus:border-sw-orange focus-visible:ring-2 focus-visible:ring-sw-orange`;

export function fieldBorder(error?: string): string {
  return error ? 'border-sw-red' : 'border-sw-border';
}

export function errorId(id: string): string {
  return `${id}-error`;
}
