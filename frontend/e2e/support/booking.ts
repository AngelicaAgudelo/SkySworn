import { expect, type APIRequestContext, type Page } from '@playwright/test';
import type { FlightDTO, FlightSearchResponseDTO } from '@skysworn/shared';
import { E2E_API_URL } from './env';
import { dayFromToday, waitForSocketEvent } from './flights';

/** `FLIGHT_JOIN`: Playwright loads `@skysworn/shared` as CommonJS, so only its types are imported. */
const FLIGHT_JOIN = 'flight.join';

/** The one-way flights of a route on `today + days`, in departure order. */
export async function flightsOn(
  request: APIRequestContext,
  origin: string,
  destination: string,
  days: number,
): Promise<FlightDTO[]> {
  const res = await request.get(`${E2E_API_URL}/flights`, {
    params: { tripType: 'ONE_WAY', origin, destination, departureDate: dayFromToday(days) },
  });
  expect(res.ok()).toBe(true);
  const { outbound } = (await res.json()) as FlightSearchResponseDTO;
  expect(outbound.length).toBeGreaterThan(0);
  return outbound;
}

/** Opens the seat map and waits until the tab is in the flight room. */
export async function openMap(page: Page, flightId: string, passengers: number): Promise<void> {
  const joined = waitForSocketEvent(page, FLIGHT_JOIN);
  await page.goto(`/flights/${flightId}/seats?passengers=${passengers}`);
  await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
  await joined;
}

/** Locks the first `count` available seats and returns their labels, e.g. `Asiento 1A, Business`. */
export async function lockSeats(page: Page, count: number): Promise<string[]> {
  const available = page.getByRole('button', { name: /, disponible$/ });
  await expect(available.first()).toBeVisible();
  const names = (
    await available.evaluateAll((buttons) =>
      buttons.map((b) => b.getAttribute('aria-label') as string),
    )
  )
    .slice(0, count)
    .map((name) => name.replace(/, disponible$/, ''));
  for (const name of names) {
    await page.getByRole('button', { name: `${name}, disponible` }).click();
    await expect(page.getByRole('button', { name: `${name}, seleccionado por ti` })).toBeVisible();
  }
  return names;
}

/** `Asiento 3A, Business` → `3A — Business`, the title of its checkout card. */
export const cardTitle = (name: string) => name.replace(/^Asiento (\w+), (\w+)$/, '$1 — $2');

const BAG_OPTIONS = ['Sin maletas', '1 maleta', '2 maletas'];

/**
 * From the seat map with every seat locked: checkout, `bags[i]` extra bags for seat i (none by
 * default), pay, and open the ticket. Returns the PNR.
 */
export async function buyLockedSeats(
  page: Page,
  seats: string[],
  bags: number[] = [],
): Promise<string> {
  await page
    .getByRole('region', { name: 'Tu selección' })
    .getByRole('button', { name: 'Continuar al pago' })
    .click();
  await expect(page.getByRole('heading', { name: 'Completa tu compra' })).toBeVisible();
  for (const [i, seat] of seats.entries()) {
    const card = page.getByRole('region', { name: cardTitle(seat) });
    await card.getByLabel('Nombre completo').fill(`Pasajero ${'ABCDEF'[i]}`);
    await card.getByLabel('Número de documento').fill(`CC1032456${i}`);
    if (bags[i]) await card.getByRole('radio', { name: BAG_OPTIONS[bags[i]] }).click();
  }
  await page.getByLabel('Correo de contacto').fill('ana@example.com');
  await page.getByLabel('Titular de la tarjeta').fill('Ana Pérez');
  await page.getByLabel('Número de tarjeta').fill('4242 4242 4242 4242');
  await page.getByLabel('Vencimiento (MM/AA)').fill('12/99');
  await page.getByLabel('CVV').fill('123');
  await page
    .getByRole('region', { name: 'Resumen de compra' })
    .getByRole('button', { name: 'Confirmar y pagar' })
    .click();
  await expect(page).toHaveURL(/\/bookings\/[A-HJ-NP-Z2-9]{6}$/);
  await expect(page.getByRole('heading', { name: 'Compra confirmada', level: 1 })).toBeVisible();
  return page.url().split('/').pop() as string;
}
