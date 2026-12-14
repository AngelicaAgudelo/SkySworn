import { expect, test, type Browser, type Page } from '@playwright/test';
import type { FlightSeatMapDTO } from '@skysworn/shared';
import { buyLockedSeats, flightsOn, lockSeats } from './support/booking';
import { E2E_API_URL } from './support/env';
import {
  dayFromToday,
  search,
  waitForFeedSubscription,
  waitForSocketEvent,
} from './support/flights';

/** `FLIGHT_JOIN`: Playwright loads `@skysworn/shared` as CommonJS, so only its types are imported. */
const FLIGHT_JOIN = 'flight.join';

/** Days no other spec uses on these routes: the purchases book seats for the rest of the run. */
const LIVE_BOOKING = { origin: 'BOG', destination: 'CTG', days: 12 };
/** K6: the seed has an almost-full BOG → MDE flight every day; this one is not used elsewhere. */
const SOLD_OUT = { origin: 'BOG', destination: 'MDE', days: 11 };
const ALMOST_FULL_AVAILABLE_SEATS = 4;

async function newTab(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  return page;
}

/** Opens the seat map and waits until the tab is in the flight room. */
async function openMap(page: Page, flightId: string, passengers: number): Promise<void> {
  const joined = waitForSocketEvent(page, FLIGHT_JOIN);
  await page.goto(`/flights/${flightId}/seats?passengers=${passengers}`);
  await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
  await joined;
}

test.describe('real-time purchase (HU3 S4)', () => {
  test('tab A buys 2 seats and tab B sees them turn BOOKED without reloading', async ({
    browser,
    request,
  }) => {
    const [flight] = await flightsOn(
      request,
      LIVE_BOOKING.origin,
      LIVE_BOOKING.destination,
      LIVE_BOOKING.days,
    );
    const [tabA, tabB] = await Promise.all([newTab(browser), newTab(browser)]);
    await openMap(tabA, flight.id, 2);
    await openMap(tabB, flight.id, 2);

    const seats = await lockSeats(tabA, 2);
    for (const seat of seats) {
      await expect(
        tabB.getByRole('button', { name: `${seat}, bloqueado por otro pasajero` }),
      ).toBeVisible();
    }

    await buyLockedSeats(tabA, seats);

    for (const seat of seats) {
      const button = tabB.getByRole('button', { name: `${seat}, ocupado` });
      await expect(button).toBeDisabled();
      await expect(button).toHaveAttribute('data-highlighted', 'true');
    }
    await tabA.screenshot({ path: test.info().outputPath('tab-a-ticket.png'), fullPage: true });
    await tabB.screenshot({
      path: test.info().outputPath('tab-b-seats-booked.png'),
      fullPage: true,
    });
  });

  test('buying the last 4 seats sells the flight out: the list and the seat map learn it live', async ({
    browser,
    request,
  }) => {
    const flights = await flightsOn(request, SOLD_OUT.origin, SOLD_OUT.destination, SOLD_OUT.days);
    const almostFull = flights.find((f) => f.availableSeats === ALMOST_FULL_AVAILABLE_SEATS);
    expect(almostFull).toBeDefined();
    const flight = almostFull as (typeof flights)[number];
    const [buyer, list, map] = await Promise.all([
      newTab(browser),
      newTab(browser),
      newTab(browser),
    ]);

    const subscribed = waitForFeedSubscription(list);
    await list.goto('/');
    await subscribed;
    await search(list, {
      origin: SOLD_OUT.origin,
      destination: SOLD_OUT.destination,
      departureDate: dayFromToday(SOLD_OUT.days),
    });
    await expect(list.getByRole('article', { name: `Vuelo ${flight.flightNumber}` })).toContainText(
      `${ALMOST_FULL_AVAILABLE_SEATS} cupos disponibles`,
    );
    await openMap(map, flight.id, 1);
    await openMap(buyer, flight.id, ALMOST_FULL_AVAILABLE_SEATS);

    const seats = await lockSeats(buyer, ALMOST_FULL_AVAILABLE_SEATS);
    // Q16 of HU2: a flight without a seat for every passenger leaves the list.
    await expect(list.getByRole('article', { name: `Vuelo ${flight.flightNumber}` })).toHaveCount(
      0,
    );

    await buyLockedSeats(buyer, seats);

    // K8: the card is already hidden at 0 seats, so the list announces the change.
    await expect(list.getByTestId('toast-region')).toContainText(
      `Vuelo ${flight.flightNumber} ahora está Agotado`,
    );
    await expect(map.getByTestId('flight-summary').getByText('Agotado')).toBeVisible();
    for (const seat of seats) {
      await expect(map.getByRole('button', { name: `${seat}, ocupado` })).toBeDisabled();
    }
    await expect(map.getByRole('button', { name: /, disponible$/ })).toHaveCount(0);
    await list.screenshot({
      path: test.info().outputPath('list-sold-out-toast.png'),
      fullPage: true,
    });
    await map.screenshot({ path: test.info().outputPath('seat-map-sold-out.png'), fullPage: true });

    const res = await request.get(`${E2E_API_URL}/flights/${flight.id}/seats`);
    expect(((await res.json()) as FlightSeatMapDTO).status).toBe('SOLD_OUT');
  });
});
