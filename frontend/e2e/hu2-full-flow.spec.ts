import { expect, test, type Browser, type Page } from '@playwright/test';
import { E2E_EXPIRY_TTL_SECONDS } from './support/env';
import { dayFromToday, search, section, waitForSocketEvent } from './support/flights';

const FLIGHT_JOIN = 'flight.join';
const SEAT_RELEASED = 'seat.released';

/** Dedicated route/day in chrome-short-ttl (Redis DB /1) for the end-to-end HU2 journey. */
const ROUTE = { origin: 'CTG', destination: 'BOG', departureDate: dayFromToday(10) };

async function newNarrowTab(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.setViewportSize({ width: 640, height: 900 });
  return page;
}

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

const seatButton = (page: Page, seat: string, state: string) =>
  page.getByRole('button', { name: `${seat}, ${state}` });
const seatNumber = (seat: string) => seat.replace(/^Asiento (\w+),.*$/, '$1');

test('full HU2 flow in two side-by-side tabs: passengers -> map -> multi-lock -> live sync -> manual release -> TTL expiry', async ({
  browser,
}) => {
  const [tabA, tabB] = await Promise.all([newNarrowTab(browser), newNarrowTab(browser)]);

  // 1. Tab A selects 2 passengers, searches flights and navigates to the chosen flight's seat map.
  await tabA.goto('/');
  await tabA.getByRole('button', { name: 'Agregar un pasajero' }).click();
  await expect(tabA.getByTestId('passenger-count')).toHaveText('2 pasajeros');
  await search(tabA, ROUTE);

  const joinedA = waitForSocketEvent(tabA, FLIGHT_JOIN);
  await section(tabA, 'Vuelos de ida')
    .getByRole('article')
    .first()
    .getByRole('button', { name: 'Seleccionar' })
    .click();
  await expect(tabA).toHaveURL(/\/flights\/([0-9a-f-]{36})\/seats\?passengers=2$/);
  await expect(tabA.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
  await joinedA;

  const flightId = tabA.url().match(/\/flights\/([0-9a-f-]{36})\/seats/)![1];

  // 2. Tab B opens the same flight map at 640 px wide and joins its realtime room.
  const joinedB = waitForSocketEvent(tabB, FLIGHT_JOIN);
  const expiredOnB = waitForReceivedEvent(tabB, SEAT_RELEASED, [flightId, '"EXPIRED"']);
  await tabB.goto(`/flights/${flightId}/seats?passengers=2`);
  await expect(tabB.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
  await joinedB;

  // 3. On 640 px, "Tu selección" and "Continuar al pago" are visible without scrolling through 20 rows.
  const panelA = tabA.getByRole('region', { name: 'Tu selección' });
  const continueA = panelA.getByRole('button', { name: 'Continuar al pago' });
  const ctaBox = await continueA.boundingBox();
  expect(ctaBox!.y + ctaBox!.height).toBeLessThanOrEqual(900);

  // 4. Tab A locks 2 seats; Tab B sees both locked live; "Continuar al pago" enables with red countdown.
  const available = tabA.getByRole('button', { name: /, disponible$/ });
  await expect(available.first()).toBeVisible();
  const [first, second] = await available.evaluateAll((buttons) =>
    buttons
      .slice(0, 2)
      .map((b) => (b.getAttribute('aria-label') as string).replace(/, disponible$/, '')),
  );

  for (const seat of [first, second]) {
    await seatButton(tabA, seat, 'disponible').click();
    await expect(seatButton(tabA, seat, 'seleccionado por ti')).toBeVisible();
  }
  await expect(panelA.getByTestId('selection-progress')).toHaveText(
    'Asientos seleccionados: 2 de 2',
  );
  await expect(continueA).toBeEnabled();
  await expect(panelA.getByTestId('lock-countdown')).toHaveAttribute('data-urgent', 'true');

  for (const seat of [first, second]) {
    await expect(seatButton(tabB, seat, 'bloqueado por otro pasajero')).toBeDisabled();
  }
  await tabA.screenshot({ path: test.info().outputPath('hu2-flow-a-locked-2.png') });
  await tabB.screenshot({ path: test.info().outputPath('hu2-flow-b-sees-2-locked.png') });

  // 5. Tab A manually releases seat 1 via ×; Tab B sees it become available live.
  await panelA.getByRole('button', { name: `Liberar asiento ${seatNumber(first)}` }).click();
  await expect(panelA.getByTestId('selection-progress')).toHaveText(
    'Asientos seleccionados: 1 de 2',
  );
  await expect(continueA).toBeDisabled();
  await expect(seatButton(tabB, first, 'disponible')).toBeEnabled();
  await tabB.screenshot({ path: test.info().outputPath('hu2-flow-b-sees-1-released.png') });

  // 6. Seat 2 expires automatically via TTL + worker; both tabs release it and Tab B can take it.
  const expiryTimeout = { timeout: (E2E_EXPIRY_TTL_SECONDS + 5) * 1000 };
  await expect(seatButton(tabA, second, 'disponible')).toBeEnabled(expiryTimeout);
  await expect(panelA.getByTestId('selection-progress')).toHaveText(
    'Asientos seleccionados: 0 de 2',
  );
  await expect(panelA.getByRole('timer')).toHaveCount(0);
  await expect(tabA.getByTestId('toast-region')).toHaveText(
    `Se venció el tiempo de reserva del asiento ${seatNumber(second)}`,
  );
  await expect(seatButton(tabB, second, 'disponible')).toBeEnabled(expiryTimeout);
  await expiredOnB;

  await seatButton(tabB, second, 'disponible').click();
  await expect(seatButton(tabB, second, 'seleccionado por ti')).toBeVisible();
  await expect(seatButton(tabA, second, 'bloqueado por otro pasajero')).toBeDisabled();
  await tabA.screenshot({ path: test.info().outputPath('hu2-flow-a-after-expiry.png') });
  await tabB.screenshot({ path: test.info().outputPath('hu2-flow-b-took-expired.png') });
});
