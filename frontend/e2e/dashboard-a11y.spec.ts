import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type WebSocketRoute,
} from '@playwright/test';
import type { FlightOccupancyMetricsDTO } from '@skysworn/shared';
import { expectNoAxeViolations, expectVisibleFocusOnTab } from './support/axe';
import { flightsOn } from './support/booking';
import { E2E_API_URL } from './support/env';

/** Route and day no other spec uses: the locks below never touch another spec's flights. */
const ROUTE = { origin: 'CTG', destination: 'MDE', days: 7 };
const WIDTHS = [1280, 640] as const;
const UNKNOWN_FLIGHT = '5d0c6a8e-3b1f-4c2d-9e8f-7a6b5c4d3e2f';
const METRICS = '**/api/flights/*/metrics';

const heading = (page: Page) => page.getByRole('heading', { name: 'Ocupación del vuelo' });
const indicator = (page: Page) => page.getByTestId('connection-indicator');

async function firstFlightId(request: APIRequestContext): Promise<string> {
  const [flight] = await flightsOn(request, ROUTE.origin, ROUTE.destination, ROUTE.days);
  return flight.id;
}

async function openLive(page: Page, flightId: string): Promise<void> {
  await page.goto(`/flights/${flightId}/dashboard`);
  await expect(heading(page)).toBeVisible();
  await expect(indicator(page)).toHaveText('En vivo');
}

/** From now on every metrics request gets the API's uniform 503. */
async function failMetrics(page: Page): Promise<void> {
  await page.route(METRICS, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        statusCode: 503,
        error: 'Service Unavailable',
        message: 'Servicio no disponible temporalmente, intenta de nuevo en un momento',
        errors: [],
      }),
    }),
  );
}

/**
 * Cuts the page's Socket.io link on demand, whatever its transport: WebSocket frames are relayed
 * to the API until `start` closes them, and long-polling requests fail until `end`.
 */
async function socketOutage(page: Page): Promise<{ start(): Promise<void>; end(): void }> {
  let down = false;
  const open: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (down) return void ws.close();
    ws.connectToServer();
    open.push(ws);
  });
  await page.route('**/socket.io/**', (route) => (down ? route.abort() : route.continue()));
  return {
    async start() {
      down = true;
      await Promise.all(open.splice(0).map((ws) => ws.close()));
    },
    end() {
      down = false;
    },
  };
}

for (const width of WIDTHS) {
  test.describe(`occupancy dashboard accessibility at ${width} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
    });

    test('live with feed entries: no axe violations and a visible focus on every stop', async ({
      page,
      request,
    }) => {
      const flightId = await firstFlightId(request);
      const res = await request.get(`${E2E_API_URL}/flights/${flightId}/metrics`);
      const { seats } = (await res.json()) as FlightOccupancyMetricsDTO;
      const seat = seats.find((s) => s.status === 'AVAILABLE')!;
      const sessionId = randomUUID();
      const lockUrl = `${E2E_API_URL}/flights/${flightId}/seats/${seat.id}/lock`;

      await openLive(page, flightId);
      expect((await request.post(lockUrl, { data: { sessionId } })).ok()).toBe(true);
      const released = await request.delete(lockUrl, { headers: { 'x-session-id': sessionId } });
      expect(released.ok()).toBe(true);
      const feed = page.getByRole('list', { name: 'Actividad reciente' });
      await expect(feed.getByRole('listitem')).toHaveCount(2);

      await expectNoAxeViolations(page);
      await expectVisibleFocusOnTab(page, ['Volver a vuelos', 'Ver mapa de asientos']);
    });

    test('SOLD_OUT with its banner: no axe violations', async ({ page, request }) => {
      const flightId = await firstFlightId(request);
      await page.route(METRICS, async (route) => {
        const metrics = (await (await route.fetch()).json()) as FlightOccupancyMetricsDTO;
        await route.fulfill({
          json: { ...metrics, flight: { ...metrics.flight, status: 'SOLD_OUT' } },
        });
      });

      await openLive(page, flightId);
      await expect(page.getByText('Este vuelo está agotado')).toBeVisible();

      await expectNoAxeViolations(page);
    });

    test('503 on the first load: no axe violations and a visible focus on "Reintentar"', async ({
      page,
      request,
    }) => {
      const flightId = await firstFlightId(request);
      await failMetrics(page);

      await page.goto(`/flights/${flightId}/dashboard`);
      await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();

      await expectNoAxeViolations(page);
      await expectVisibleFocusOnTab(page, ['Volver a vuelos', 'Reintentar']);
    });

    test('unknown flight: no axe violations', async ({ page }) => {
      await page.goto(`/flights/${UNKNOWN_FLIGHT}/dashboard`);
      await expect(page.getByRole('heading', { name: 'Vuelo no encontrado' })).toBeVisible();

      await expectNoAxeViolations(page);
    });

    test('"Sin sincronizar" after a failed resync: no axe violations', async ({
      page,
      request,
    }) => {
      const flightId = await firstFlightId(request);
      const outage = await socketOutage(page);
      await openLive(page, flightId);

      await outage.start();
      await expect(indicator(page)).toHaveText('Reconectando…');
      await failMetrics(page);
      outage.end();
      await expect(indicator(page)).toHaveText('Sin sincronizar');
      await expect(page.getByText('No se pudo sincronizar con el servidor')).toBeVisible();

      await expectNoAxeViolations(page);
    });
  });
}
