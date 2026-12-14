import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import type { FlightDTO, FlightOccupancyMetricsDTO } from '@skysworn/shared';
import { buyLockedSeats, flightsOn, lockSeats, openMap } from './support/booking';
import { E2E_API_URL } from './support/env';

/** Route and days no other spec uses: the purchases book seats for the rest of the run. */
const LIVE = { origin: 'CLO', destination: 'MDE', days: 8 };
/** K6: the seed's BOG → MDE 19:45 flight is almost full every day; day 13 is not used elsewhere. */
const SOLD_OUT = { origin: 'BOG', destination: 'MDE', days: 13 };
const ALMOST_FULL_AVAILABLE_SEATS = 4;

const percent = new Intl.NumberFormat('es-CO', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
/** Same rounding as `computeOccupancyMetrics` and same format as the dashboard (Q14). */
const rate = (part: number, total: number) =>
  `${percent.format(Math.round((part / total) * 1000) / 10)}\u202F%`;

async function newTab(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  return page;
}

async function metricsOf(
  request: APIRequestContext,
  flightId: string,
): Promise<FlightOccupancyMetricsDTO> {
  const res = await request.get(`${E2E_API_URL}/flights/${flightId}/metrics`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as FlightOccupancyMetricsDTO;
}

/**
 * Opens the dashboard and marks the document: the mark is gone if the page ever reloads. The
 * metrics are asked for only once the room join is acknowledged (D1), so the heading means live.
 */
async function openDashboard(page: Page, flightId: string): Promise<void> {
  await page.goto(`/flights/${flightId}/dashboard`);
  await expect(page.getByRole('heading', { name: 'Ocupación del vuelo' })).toBeVisible();
  await expect(page.getByTestId('connection-indicator')).toHaveText('En vivo');
  await page.evaluate(() => {
    (window as unknown as { dashboardMark: boolean }).dashboardMark = true;
  });
}

async function expectNotReloaded(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => (window as unknown as { dashboardMark?: boolean }).dashboardMark),
  ).toBe(true);
}

async function expectCounts(
  page: Page,
  counts: { available: number; locked: number; booked: number },
): Promise<void> {
  for (const state of ['available', 'locked', 'booked'] as const) {
    const count = counts[state];
    await expect(page.getByTestId(`kpi-${state}`).getByTestId('kpi-count')).toHaveText(
      String(count),
    );
  }
}

const feed = (page: Page) => page.getByRole('list', { name: 'Actividad reciente' });
/** `Asiento 3A, Business` → `3A`. */
const seatNumber = (label: string) => label.replace(/^Asiento (\w+),.*$/, '$1');

test.describe('occupancy dashboard in real time (spec §9, Q17)', () => {
  test('tab B follows tab A locking 2 seats, releasing 1 and buying the other, without reloading', async ({
    browser,
    request,
  }) => {
    const [flight] = await flightsOn(request, LIVE.origin, LIVE.destination, LIVE.days);
    const { summary } = await metricsOf(request, flight.id);
    const [tabA, tabB] = await Promise.all([newTab(browser), newTab(browser)]);
    await openDashboard(tabB, flight.id);
    await expectCounts(tabB, summary);

    await openMap(tabA, flight.id, 2);
    const [kept, released] = await lockSeats(tabA, 2);
    await expectCounts(tabB, {
      available: summary.available - 2,
      locked: summary.locked + 2,
      booked: summary.booked,
    });
    await expect(feed(tabB).getByRole('listitem')).toHaveCount(2);
    await expect(feed(tabB)).toContainText(`Asiento ${seatNumber(kept)} bloqueado`);
    await expect(feed(tabB)).toContainText(`Asiento ${seatNumber(released)} bloqueado`);
    await tabB.screenshot({ path: test.info().outputPath('dashboard-b-2-locked.png') });

    await tabA
      .getByRole('region', { name: 'Tu selección' })
      .getByRole('button', { name: `Liberar asiento ${seatNumber(released)}` })
      .click();
    await expectCounts(tabB, {
      available: summary.available - 1,
      locked: summary.locked + 1,
      booked: summary.booked,
    });
    await expect(feed(tabB).getByRole('listitem').first()).toContainText(
      `Asiento ${seatNumber(released)} liberado manualmente`,
    );

    // D2: the purchase needs as many seats as passengers, so tab A goes on for 1 passenger.
    await openMap(tabA, flight.id, 1);
    await expect(tabA.getByRole('button', { name: `${kept}, seleccionado por ti` })).toBeVisible();
    await buyLockedSeats(tabA, [kept]);

    await expectCounts(tabB, {
      available: summary.available - 1,
      locked: summary.locked,
      booked: summary.booked + 1,
    });
    await expect(tabB.getByTestId('kpi-occupancy')).toContainText(
      rate(summary.booked + 1, summary.total),
    );
    await expect(feed(tabB).getByRole('listitem').first()).toContainText(
      `Asiento ${seatNumber(kept)} confirmado`,
    );
    await expect(feed(tabB).getByRole('listitem')).toHaveCount(4);
    await expectNotReloaded(tabB);
    await tabB.screenshot({ path: test.info().outputPath('dashboard-b-bought.png') });
  });

  test('tab B shows the flight sold out live when tab A buys its last seats', async ({
    browser,
    request,
  }) => {
    const flights: FlightDTO[] = await flightsOn(
      request,
      SOLD_OUT.origin,
      SOLD_OUT.destination,
      SOLD_OUT.days,
    );
    const flight = flights.find((f) => f.departureTime.endsWith('T19:45:00.000Z'));
    expect(flight).toBeDefined();
    const { summary } = await metricsOf(request, flight!.id);
    expect(summary).toMatchObject({ available: ALMOST_FULL_AVAILABLE_SEATS, locked: 0 });

    const [tabA, tabB] = await Promise.all([newTab(browser), newTab(browser)]);
    await openDashboard(tabB, flight!.id);
    await expect(tabB.getByText('Este vuelo está agotado')).toHaveCount(0);

    await openMap(tabA, flight!.id, ALMOST_FULL_AVAILABLE_SEATS);
    const seats = await lockSeats(tabA, ALMOST_FULL_AVAILABLE_SEATS);
    await buyLockedSeats(tabA, seats);

    await expectCounts(tabB, { available: 0, locked: 0, booked: summary.total });
    await expect(tabB.getByTestId('kpi-available')).toContainText('0,0\u202F%');
    await expect(tabB.getByTestId('kpi-occupancy')).toContainText('100,0\u202F%');
    await expect(tabB.getByTestId('dashboard-flight-summary').getByText('Agotado')).toBeVisible();
    const banner = tabB.getByRole('status').filter({ hasText: 'Este vuelo está agotado' });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Volver a la búsqueda' })).toBeVisible();
    await expect(feed(tabB).getByRole('listitem').first()).toContainText(
      'Vuelo marcado como Agotado',
    );
    await expect(feed(tabB)).toContainText(
      `Asientos ${seats
        .map(seatNumber)
        .sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b))
        .join(', ')} confirmados`,
    );
    await expectNotReloaded(tabB);
    await tabB.screenshot({ path: test.info().outputPath('dashboard-b-sold-out.png') });
  });
});
