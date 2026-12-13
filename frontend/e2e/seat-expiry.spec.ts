import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { E2E_EXPIRY_API_URL, E2E_EXPIRY_TTL_SECONDS } from './support/env';
import { dayFromToday, waitForSocketEvent } from './support/flights';

/** Event names: Playwright loads `@skysworn/shared` as CommonJS, so only its types are imported. */
const FLIGHT_JOIN = 'flight.join';
const SEAT_RELEASED = 'seat.released';

/** A route and day no other spec touches. */
const ROUTE = { origin: 'MDE', destination: 'CTG', departureDate: dayFromToday(9) };

async function firstFlightId(request: APIRequestContext): Promise<string> {
  const res = await request.get(`${E2E_EXPIRY_API_URL}/flights`, {
    params: { tripType: 'ONE_WAY', ...ROUTE },
  });
  expect(res.ok()).toBe(true);
  const { outbound } = (await res.json()) as FlightSearchResponseDTO;
  expect(outbound.length).toBeGreaterThan(0);
  return outbound[0].id;
}

async function newTab(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.setViewportSize({ width: 640, height: 900 });
  return page;
}

/** Resolves once a server → client frame of `event` carries every one of `texts`. */
function waitForReceivedEvent(page: Page, event: string, texts: string[]): Promise<void> {
  return new Promise((resolve) => {
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        const frame = String(payload);
        if ([`"${event}"`, ...texts].every((text) => frame.includes(text))) resolve();
      });
    });
  });
}

async function openMap(page: Page, flightId: string): Promise<void> {
  const joined = waitForSocketEvent(page, FLIGHT_JOIN);
  await page.goto(`/flights/${flightId}/seats?passengers=1`);
  await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
  await joined;
}

const seatButton = (page: Page, seat: string, state: string) =>
  page.getByRole('button', { name: `${seat}, ${state}` });

test('a lock that runs out counts down to 00:00 in red and the seat is free again in both tabs', async ({
  browser,
  request,
}) => {
  const flightId = await firstFlightId(request);
  const [tabA, tabB] = await Promise.all([newTab(browser), newTab(browser)]);
  const expiredOnB = waitForReceivedEvent(tabB, SEAT_RELEASED, [flightId, '"EXPIRED"']);
  await openMap(tabA, flightId);
  await openMap(tabB, flightId);

  const available = tabA.getByRole('button', { name: /, disponible$/ }).first();
  const seat = ((await available.getAttribute('aria-label')) as string).replace(
    /, disponible$/,
    '',
  );
  const seatNumber = seat.replace(/^Asiento (\w+),.*$/, '$1');
  await available.click();
  await expect(seatButton(tabA, seat, 'seleccionado por ti')).toBeVisible();
  await expect(seatButton(tabB, seat, 'bloqueado por otro pasajero')).toBeDisabled();

  const panelA = tabA.getByRole('region', { name: 'Tu selección' });
  const countdown = panelA.getByTestId('lock-countdown');
  await expect(countdown.getByRole('timer')).toHaveText(/^00:0\d$/);
  // Under a minute from the start: the TTL is a few seconds.
  await expect(countdown).toHaveAttribute('data-urgent', 'true');
  await panelA.screenshot({ path: test.info().outputPath('expiry-a-countdown-red.png') });

  const expiryTimeout = { timeout: (E2E_EXPIRY_TTL_SECONDS + 5) * 1000 };
  await expect(seatButton(tabA, seat, 'disponible')).toBeEnabled(expiryTimeout);
  await expect(panelA.getByRole('timer')).toHaveCount(0);
  await expect(tabA.getByTestId('toast-region')).toHaveText(
    `Se venció el tiempo de reserva del asiento ${seatNumber}`,
  );
  await expect(seatButton(tabB, seat, 'disponible')).toBeEnabled(expiryTimeout);
  await tabA.screenshot({ path: test.info().outputPath('expiry-a-released.png') });
  await tabB.screenshot({ path: test.info().outputPath('expiry-b-released.png') });

  // The server released it as well: the worker sent the event and B can take the seat now.
  await expiredOnB;
  await seatButton(tabB, seat, 'disponible').click();
  await expect(seatButton(tabB, seat, 'seleccionado por ti')).toBeVisible();
  await expect(seatButton(tabA, seat, 'bloqueado por otro pasajero')).toBeDisabled();
});
