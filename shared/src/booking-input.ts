/**
 * Passenger and contact rules of HU3 (Q8), shared by the checkout form and the bookings API so
 * both accept and reject exactly the same input. Each `*Error` returns the message to show, or
 * `null` when the normalized value is valid.
 */

export const FULL_NAME_MIN_LENGTH = 3;
export const FULL_NAME_MAX_LENGTH = 80;
export const CONTACT_EMAIL_MAX_LENGTH = 254;

/** Letters (accents included), then letters, spaces, `'` or `-`. */
const PERSON_NAME = /^\p{L}[\p{L}\p{M}' -]*$/u;
const DOCUMENT_NUMBER = /^[A-Z0-9]{5,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trims and collapses repeated whitespace into one space. */
export function normalizeFullName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeDocumentNumber(raw: string): string {
  return raw.trim().toUpperCase();
}

export function normalizeContactEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Same characters as a passenger name, within `[min, max]` once normalized. */
export function isPersonName(raw: string, min: number, max: number): boolean {
  const value = normalizeFullName(raw);
  return value.length >= min && value.length <= max && PERSON_NAME.test(value);
}

export function fullNameError(raw: string): string | null {
  const value = normalizeFullName(raw);
  if (value === '') return 'Ingresa el nombre completo';
  if (!PERSON_NAME.test(value)) return "Usa solo letras, espacios, ' y -";
  if (value.length < FULL_NAME_MIN_LENGTH || value.length > FULL_NAME_MAX_LENGTH) {
    return `Debe tener entre ${FULL_NAME_MIN_LENGTH} y ${FULL_NAME_MAX_LENGTH} caracteres`;
  }
  return null;
}

export function documentNumberError(raw: string): string | null {
  const value = normalizeDocumentNumber(raw);
  if (value === '') return 'Ingresa el número de documento';
  if (!DOCUMENT_NUMBER.test(value)) {
    return 'Usa de 5 a 20 letras o números, sin espacios ni símbolos';
  }
  return null;
}

export function contactEmailError(raw: string): string | null {
  const value = normalizeContactEmail(raw);
  if (value === '') return 'Ingresa el correo de contacto';
  if (value.length > CONTACT_EMAIL_MAX_LENGTH || !EMAIL.test(value)) {
    return 'Ingresa un correo válido';
  }
  return null;
}
