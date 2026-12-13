export const FIELD_CONTROL_CLASS =
  'w-full rounded-sw-sm border bg-sw-white px-3 py-2.5 text-sw-charcoal outline-none transition-colors focus:border-sw-orange focus-visible:ring-2 focus-visible:ring-sw-orange';

export function fieldBorder(error?: string): string {
  return error ? 'border-sw-red' : 'border-sw-border';
}

export function errorId(id: string): string {
  return `${id}-error`;
}
