import { expect, test, type APIRequestContext } from '@playwright/test';
import type {
  FlightDTO,
  FlightOccupancyMetricsDTO,
  FlightSearchResponseDTO,
} from '@skysworn/shared';
import { E2E_API_URL } from './support/env';
import { dayFromToday, search } from './support/flights';

const ROUTE = { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(1) };

/** BOG → MDE at 19:45 UTC is the seed's almost full flight: every seat state is likely present. */
async function almostFullFlight(request: APIRequestContext): Promise<FlightDTO> {
  const res = await request.get(`${E2E_API_URL}/flights`, {
    params: { tripType: 'ONE_WAY', ...ROUTE },
  });
  expect(res.ok()).toBe(true);
  const { outbound } = (await res.json()) as FlightSearchResponseDTO;
  const flight = outbound.find((f) => f.departureTime.endsWith('T19:45:00.000Z'));
  expect(flight).toBeDefined();
  return flight!;
}

async function metricsOf(
  request: APIRequestContext,
  flightId: string,
): Promise<FlightOccupancyMetricsDTO> {
  const res = await request.get(`${E2E_API_URL}/flights/${flightId}/metrics`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as FlightOccupancyMetricsDTO;
}

test.describe('occupancy dashboard (static)', () => {
  test('is reached from the search and the seat map and shows the API numbers', async ({
    page,
    request,
  }) => {
    const flight = await almostFullFlight(request);
    const { summary, byCabin } = await metricsOf(request, flight.id);

    await page.goto('/');
    await search(page, ROUTE);
    await page
      .getByRole('article', { name: `Vuelo ${flight.flightNumber}` })
      .getByRole('link', { name: 'Ver ocupación' })
      .click();

    await expect(page).toHaveURL(`/flights/${flight.id}/dashboard`);
    await expect(page.getByRole('heading', { name: 'Ocupación del vuelo' })).toBeVisible();
    await expect(page).toHaveTitle('SkySworn — Ocupación');
    await expect(page.getByTestId('kpi-available').getByTestId('kpi-count')).toHaveText(
      String(summary.available),
    );
    await expect(page.getByTestId('kpi-locked').getByTestId('kpi-count')).toHaveText(
      String(summary.locked),
    );
    await expect(page.getByTestId('kpi-booked').getByTestId('kpi-count')).toHaveText(
      String(summary.booked),
    );
    await expect(
      page.getByRole('img', {
        name: new RegExp(`^Ocupación total: ${summary.booked} ocupados?, .* de ${summary.total} `),
      }),
    ).toBeVisible();
    const business = page.getByRole('region', { name: 'Business' });
    await expect(business.getByTestId('cabin-booked')).toHaveText(String(byCabin.BUSINESS.booked));
    await expect(business.getByTestId('cabin-available')).toHaveText(
      String(byCabin.BUSINESS.available),
    );
    await page.screenshot({ path: test.info().outputPath('dashboard.png'), fullPage: true });

    await page.getByRole('link', { name: 'Ver mapa de asientos' }).click();
    await expect(page).toHaveURL(`/flights/${flight.id}/seats?passengers=1`);
    await page.getByRole('link', { name: 'Ver ocupación en vivo' }).click();
    await expect(page).toHaveURL(`/flights/${flight.id}/dashboard`);
    await expect(page.getByRole('heading', { name: 'Ocupación del vuelo' })).toBeVisible();

    await page.getByRole('link', { name: 'Volver a vuelos' }).click();
    await expect(page.getByRole('button', { name: 'Buscar vuelos' })).toBeVisible();
  });

  test('fits 640 px in one column with the header actions on a single line', async ({
    page,
    request,
  }) => {
    const flight = await almostFullFlight(request);
    await page.setViewportSize({ width: 640, height: 900 });
    await page.goto(`/flights/${flight.id}/dashboard`);
    await expect(page.getByRole('heading', { name: 'Ocupación del vuelo' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    // One line of the secondary button: py-2.5 + leading-6 + border = 46 px.
    const seatMap = await page.getByRole('link', { name: 'Ver mapa de asientos' }).boundingBox();
    expect(seatMap!.height).toBeLessThanOrEqual(46);
    const [available, locked] = await Promise.all([
      page.getByTestId('kpi-available').boundingBox(),
      page.getByTestId('kpi-locked').boundingBox(),
    ]);
    expect(locked!.y).toBeGreaterThan(available!.y + available!.height);
    await page.screenshot({ path: test.info().outputPath('dashboard-640px.png'), fullPage: true });
  });

  for (const width of [1280, 1024, 768]) {
    test(`keeps the KPI cards one height with the global bar on its own row at ${width} px`, async ({
      page,
      request,
    }) => {
      const flight = await almostFullFlight(request);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/flights/${flight.id}/dashboard`);
      await expect(page.getByTestId('connection-indicator')).toHaveText('En vivo');

      const cards = await Promise.all(
        ['available', 'locked', 'booked', 'occupancy'].map(
          async (card) => (await page.getByTestId(`kpi-${card}`).boundingBox())!,
        ),
      );
      for (const card of cards)
        expect(Math.abs(card.height - cards[0].height)).toBeLessThanOrEqual(1);

      const bar = page.getByRole('img', { name: /^Ocupación total: / });
      await expect(page.getByTestId('kpi-occupancy').getByRole('img')).toHaveCount(0);
      const barBox = (await bar.boundingBox())!;
      const left = Math.min(...cards.map((c) => c.x));
      const right = Math.max(...cards.map((c) => c.x + c.width));
      expect(barBox.y).toBeGreaterThan(Math.max(...cards.map((c) => c.y + c.height)));
      // The bar sits in a padded card as wide as the grid.
      expect(barBox.x - left).toBeLessThanOrEqual(32);
      expect(right - (barBox.x + barBox.width)).toBeLessThanOrEqual(32);
    });
  }

  test('answers an unknown flight and a malformed id with "Vuelo no encontrado"', async ({
    page,
  }) => {
    for (const id of ['5d0c6a8e-3b1f-4c2d-9e8f-7a6b5c4d3e2f', 'not-a-uuid']) {
      await page.goto(`/flights/${id}/dashboard`);
      await expect(page.getByRole('heading', { name: 'Vuelo no encontrado' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    }
  });
});
