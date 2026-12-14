import { expect, test, type Browser, type Page } from '@playwright/test';
import type { FlightSeatMapDTO } from '@skysworn/shared';
import { buyLockedSeats, cardTitle, flightsOn, lockSeats, openMap } from './support/booking';
import { E2E_API_URL } from './support/env';
import {
  dayFromToday,
  search,
  section,
  setPassengers,
  waitForFeedSubscription,
} from './support/flights';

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

test.describe('real-time purchase (HU3 S4 and the spec §9 two-tab scenario of S5)', () => {
  test('tab A searches, locks 2 seats, adds bags, pays and keeps the PNR after F5; tab B sees both seats BOOKED live', async ({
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
    await openMap(tabB, flight.id, 2);

    await tabA.goto('/');
    await setPassengers(tabA, 2);
    await search(tabA, {
      origin: LIVE_BOOKING.origin,
      destination: LIVE_BOOKING.destination,
      departureDate: dayFromToday(LIVE_BOOKING.days),
    });
    await section(tabA, 'Vuelos de ida')
      .getByRole('article', { name: `Vuelo ${flight.flightNumber}` })
      .getByRole('button', { name: 'Seleccionar' })
      .click();
    await expect(tabA).toHaveURL(new RegExp(`/flights/${flight.id}/seats\\?passengers=2$`));

    const seats = await lockSeats(tabA, 2);
    for (const seat of seats) {
      await expect(
        tabB.getByRole('button', { name: `${seat}, bloqueado por otro pasajero` }),
      ).toBeVisible();
    }

    const pnr = await buyLockedSeats(tabA, seats, [2, 1]);

    for (const seat of seats) {
      const button = tabB.getByRole('button', { name: `${seat}, ocupado` });
      await expect(button).toBeDisabled();
      await expect(button).toHaveAttribute('data-highlighted', 'true');
    }

    async function expectTicket() {
      await expect(tabA.getByTestId('pnr-code')).toHaveText(pnr);
      const passengers = tabA.getByRole('region', { name: 'Pasajeros' }).getByRole('listitem');
      await expect(passengers).toHaveCount(2);
      await expect(passengers.nth(0)).toContainText(cardTitle(seats[0]));
      await expect(passengers.nth(0)).toContainText('2 maletas adicionales');
      await expect(passengers.nth(1)).toContainText(cardTitle(seats[1]));
      await expect(passengers.nth(1)).toContainText('1 maleta adicional');
    }
    await expectTicket();
    await tabA.screenshot({ path: test.info().outputPath('tab-a-ticket.png'), fullPage: true });
    await tabB.screenshot({
      path: test.info().outputPath('tab-b-seats-booked.png'),
      fullPage: true,
    });

    await tabA.reload();

    await expect(tabA.getByRole('heading', { name: 'Compra confirmada', level: 1 })).toBeVisible();
    await expectTicket();
    await tabA.screenshot({
      path: test.info().outputPath('tab-a-ticket-after-reload.png'),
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
    await expect(map.getByRole('alert')).toContainText(
      'Este vuelo está agotado. Ya no quedan asientos disponibles.',
    );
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
