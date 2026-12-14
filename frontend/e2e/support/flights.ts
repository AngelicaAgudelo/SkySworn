import { expect, type Page } from '@playwright/test';

/** `YYYY-MM-DD`, UTC, like the seed (flights from today+1 to today+14). */
export function dayFromToday(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export interface Search {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string;
}

export async function fillSearch(page: Page, search: Search): Promise<void> {
  if (search.returnDate) {
    await page.getByRole('radio', { name: 'Ida y vuelta' }).click();
  }
  await page.getByLabel('Origen', { exact: true }).selectOption(search.origin);
  await page.getByLabel('Destino', { exact: true }).selectOption(search.destination);
  await page.getByLabel('Fecha de ida', { exact: true }).fill(search.departureDate);
  if (search.returnDate) {
    await page.getByLabel('Fecha de regreso', { exact: true }).fill(search.returnDate);
  }
}

/** Raises the search stepper from 1 to `passengers`. */
export async function setPassengers(page: Page, passengers: number): Promise<void> {
  const add = page.getByRole('button', { name: 'Agregar un pasajero' });
  for (let i = 1; i < passengers; i += 1) await add.click();
  await expect(page.getByTestId('passenger-count')).toHaveText(new RegExp(`^${passengers} `));
}

export async function search(page: Page, values: Search): Promise<void> {
  await fillSearch(page, values);
  await page.getByRole('button', { name: 'Buscar vuelos' }).click();
  await expect(page.getByRole('heading', { name: 'Vuelos de ida' })).toBeVisible();
}

export function section(page: Page, title: 'Vuelos de ida' | 'Vuelos de vuelta') {
  return page.getByRole('region', { name: title });
}

/** Resolves once a client → server socket.io event reached the server, over long-polling or the WebSocket. */
export function waitForSocketEvent(page: Page, event: string): Promise<void> {
  const marker = `"${event}"`;
  return new Promise((resolve) => {
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.postData()?.includes(marker)) {
        void request.response().then(() => resolve());
      }
    });
    page.on('websocket', (socket) => {
      socket.on('framesent', ({ payload }) => {
        if (String(payload).includes(marker)) resolve();
      });
    });
  });
}

/**
 * Resolves once a server → client socket.io event carries `event` and every one of `texts`, over
 * the WebSocket or long-polling: socket.io delivers over polling until (or unless) its upgrade
 * succeeds, and a WebSocket-only watch misses those events (seat-expiry hung on it, Q9).
 */
export function waitForReceivedEvent(page: Page, event: string, texts: string[]): Promise<void> {
  const expected = [`"${event}"`, ...texts];
  const matches = (payload: string) => expected.every((text) => payload.includes(text));
  return new Promise((resolve) => {
    page.on('response', (response) => {
      if (response.request().method() !== 'GET' || !response.url().includes('/socket.io/')) return;
      void response.text().then(
        (body) => matches(body) && resolve(),
        () => undefined,
      );
    });
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        if (matches(String(payload))) resolve();
      });
    });
  });
}

export function waitForFeedSubscription(page: Page): Promise<void> {
  return waitForSocketEvent(page, 'flights:subscribe');
}
