import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import type { FlightDTO, FlightSearchResponseDTO } from '@skysworn/shared';
import { E2E_API_URL } from './support/env';
import {
  dayFromToday,
  search,
  waitForFeedSubscription,
  waitForSocketEvent,
} from './support/flights';

/** `FLIGHT_JOIN`: Playwright loads `@skysworn/shared` as CommonJS, so only its types are imported. */
const FLIGHT_JOIN = 'flight.join';

/** A route and day no other spec touches: these cases lock seats and cancel a flight. */
const ROUTE = { origin: 'BOG', destination: 'CLO', departureDate: dayFromToday(6) };

async function routeFlights(request: APIRequestContext): Promise<FlightDTO[]> {
  const res = await request.get(`${E2E_API_URL}/flights`, {
    params: { tripType: 'ONE_WAY', ...ROUTE },
  });
  expect(res.ok()).toBe(true);
  const { outbound } = (await res.json()) as FlightSearchResponseDTO;
  expect(outbound.length).toBeGreaterThan(1);
  return outbound;
}

async function newTab(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

/** Opens the seat map and waits until the tab is in the flight room. */
async function openMap(page: Page, flightId: string, passengers: number): Promise<void> {
  const joined = waitForSocketEvent(page, FLIGHT_JOIN);
  await page.goto(`/flights/${flightId}/seats?passengers=${passengers}`);
  await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
  await joined;
}

async function availableSeatNames(page: Page, count: number): Promise<string[]> {
  const available = page.getByRole('button', { name: /, disponible$/ });
  await expect(available.first()).toBeVisible();
  const names = await available.evaluateAll((buttons) =>
    buttons.map((b) => b.getAttribute('aria-label') as string),
  );
  return names.slice(0, count).map((name) => name.replace(/, disponible$/, ''));
}

const seatButton = (page: Page, seat: string, state: string) =>
  page.getByRole('button', { name: `${seat}, ${state}` });
const seatNumber = (seat: string) => seat.replace(/^Asiento (\w+),.*$/, '$1');

test.describe('realtime seat map', () => {
  test('locks and releases in tab A show up live in tab B and in the flight list of tab C', async ({
    browser,
    request,
  }) => {
    const [flight] = await routeFlights(request);
    const [tabA, tabB, tabC] = await Promise.all([
      newTab(browser),
      newTab(browser),
      newTab(browser),
    ]);
    await Promise.all([tabA, tabB].map((tab) => tab.setViewportSize({ width: 640, height: 900 })));

    const subscribed = waitForFeedSubscription(tabC);
    await tabC.goto('/');
    await subscribed;
    await search(tabC, ROUTE);
    const card = tabC.getByRole('article', { name: `Vuelo ${flight.flightNumber}` });
    await expect(card).toContainText(`${flight.availableSeats} cupos disponibles`);

    await openMap(tabA, flight.id, 2);
    await openMap(tabB, flight.id, 2);
    const [first, second] = await availableSeatNames(tabA, 2);

    for (const seat of [first, second]) {
      await seatButton(tabA, seat, 'disponible').click();
      await expect(seatButton(tabA, seat, 'seleccionado por ti')).toBeVisible();
    }

    for (const seat of [first, second]) {
      await expect(seatButton(tabB, seat, 'bloqueado por otro pasajero')).toBeDisabled();
    }
    await expect(seatButton(tabB, second, 'bloqueado por otro pasajero')).toHaveAttribute(
      'data-highlighted',
      'true',
    );
    await expect(card).toContainText(`${flight.availableSeats - 2} cupos disponibles`);
    await tabA.screenshot({ path: test.info().outputPath('realtime-a-locked-2.png') });
    await tabB.screenshot({ path: test.info().outputPath('realtime-b-sees-2-locked.png') });
    await tabC.screenshot({ path: test.info().outputPath('realtime-c-list-minus-2.png') });

    const panelA = tabA.getByRole('region', { name: 'Tu selección' });
    await panelA.getByRole('button', { name: `Liberar asiento ${seatNumber(first)}` }).click();

    await expect(seatButton(tabB, first, 'disponible')).toBeEnabled();
    await expect(seatButton(tabB, first, 'disponible')).toHaveAttribute('data-highlighted', 'true');
    await expect(seatButton(tabB, second, 'bloqueado por otro pasajero')).toBeDisabled();
    await expect(card).toContainText(`${flight.availableSeats - 1} cupos disponibles`);
    await tabB.screenshot({ path: test.info().outputPath('realtime-b-sees-1-released.png') });

    // Tab B can take the seat A just let go, without reloading.
    await seatButton(tabB, first, 'disponible').click();
    await expect(seatButton(tabB, first, 'seleccionado por ti')).toBeVisible();
    await expect(seatButton(tabA, first, 'bloqueado por otro pasajero')).toBeDisabled();

    await panelA.getByRole('button', { name: 'Liberar todos' }).click();
    await tabB
      .getByRole('region', { name: 'Tu selección' })
      .getByRole('button', { name: 'Liberar todos' })
      .click();
    await expect(card).toContainText(`${flight.availableSeats} cupos disponibles`);
  });

  test('a cancellation while tab B is on the map blocks it live and offers the way back', async ({
    browser,
    request,
  }) => {
    const flight = (await routeFlights(request))[1];
    const tabB = await newTab(browser);
    await openMap(tabB, flight.id, 1);
    const [seat] = await availableSeatNames(tabB, 1);

    const patch = await request.patch(`${E2E_API_URL}/flights/${flight.id}/status`, {
      data: { status: 'CANCELLED' },
    });
    expect(patch.ok()).toBe(true);

    try {
      const alert = tabB.getByRole('alert');
      await expect(alert).toContainText('Este vuelo fue cancelado');
      await expect(seatButton(tabB, seat, 'disponible')).toBeDisabled();
      await expect(
        tabB.getByRole('region', { name: 'Tu selección' }).getByRole('button', {
          name: 'Continuar al pago',
        }),
      ).toBeDisabled();
      await tabB.screenshot({
        path: test.info().outputPath('realtime-b-cancelled.png'),
        fullPage: true,
      });

      await alert.getByRole('link', { name: 'Volver a la búsqueda' }).click();
      await expect(tabB).toHaveURL(/\/$/);
    } finally {
      await request.patch(`${E2E_API_URL}/flights/${flight.id}/status`, {
        data: { status: 'SCHEDULED' },
      });
    }
  });
});
