import { describe, expect, it } from 'vitest';
import {
  contactEmailError,
  documentNumberError,
  fullNameError,
  normalizeContactEmail,
  normalizeDocumentNumber,
  normalizeFullName,
} from '../src';

describe('shared/booking-input — passenger name (Q8)', () => {
  it('trims and collapses repeated spaces', () => {
    expect(normalizeFullName('  Ana   María \t Pérez  ')).toBe('Ana María Pérez');
  });

  it.each([
    ['Ana María Pérez', null],
    ["José O'Neil-Núñez", null],
    ['  Ana   Ruiz  ', null],
    ['Íñigo', null],
    ['Ana', null],
    ['A'.repeat(80), null],
    ['', 'Ingresa el nombre completo'],
    ['   ', 'Ingresa el nombre completo'],
    ['Al', 'Debe tener entre 3 y 80 caracteres'],
    ['A'.repeat(81), 'Debe tener entre 3 y 80 caracteres'],
    ['Ana 3', "Usa solo letras, espacios, ' y -"],
    ['Ana_María', "Usa solo letras, espacios, ' y -"],
    ["'--", "Usa solo letras, espacios, ' y -"],
  ])('%j → %j', (raw, error) => {
    expect(fullNameError(raw)).toBe(error);
  });
});

describe('shared/booking-input — document number (Q8)', () => {
  it('trims and upper-cases', () => {
    expect(normalizeDocumentNumber(' ab12345 ')).toBe('AB12345');
  });

  it.each([
    ['1032456789', null],
    ['ab12345', null],
    ['12345', null],
    ['1'.repeat(20), null],
    ['', 'Ingresa el número de documento'],
    ['1234', 'Usa de 5 a 20 letras o números, sin espacios ni símbolos'],
    ['1'.repeat(21), 'Usa de 5 a 20 letras o números, sin espacios ni símbolos'],
    ['12.345.678', 'Usa de 5 a 20 letras o números, sin espacios ni símbolos'],
    ['CC 12345', 'Usa de 5 a 20 letras o números, sin espacios ni símbolos'],
    ['ÑAÑ12345', 'Usa de 5 a 20 letras o números, sin espacios ni símbolos'],
  ])('%j → %j', (raw, error) => {
    expect(documentNumberError(raw)).toBe(error);
  });
});

describe('shared/booking-input — contact email (Q8, Q13)', () => {
  it('trims and lower-cases', () => {
    expect(normalizeContactEmail('  Ana.Perez@Example.COM ')).toBe('ana.perez@example.com');
  });

  const atLimit = `${'a'.repeat(64)}@${'b'.repeat(185)}.com`;

  it.each([
    ['ana@example.com', null],
    [' Ana@Example.co ', null],
    [atLimit, null],
    ['', 'Ingresa el correo de contacto'],
    ['ana@', 'Ingresa un correo válido'],
    ['ana@example', 'Ingresa un correo válido'],
    ['ana example@x.com', 'Ingresa un correo válido'],
    [`a${atLimit}`, 'Ingresa un correo válido'],
  ])('%j → %j', (raw, error) => {
    expect(contactEmailError(raw)).toBe(error);
  });

  it('the limit case is exactly 254 characters', () => {
    expect(atLimit).toHaveLength(254);
  });
});
