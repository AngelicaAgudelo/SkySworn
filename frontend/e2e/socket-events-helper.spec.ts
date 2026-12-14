import { expect, test, type Browser, type Page } from '@playwright/test';
import { flightsOn, lockSeats, openMap } from './support/booking';
import { waitForReceivedEvent } from './support/flights';

/** A route no other spec uses; the lock is released at the end. */
const ROUTE = { origin: 'CTG', destination: 'CLO', days: 5 };

async function newTab(browser: Browser, blockWebSocket: boolean): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  // Socket.io falls back to long-polling when the WebSocket upgrade fails.
  if (blockWebSocket) await page.routeWebSocket(/socket\.io/, (ws) => ws.close());
  return page;
}

// Socket.io delivers an event over long-polling until (or unless) its WebSocket upgrade succeeds;
// seat-expiry hung for 30 s when a helper only read WebSocket frames (Q9, H6).
for (const blockWebSocket of [false, true]) {
  test(`waitForReceivedEvent sees an event over ${blockWebSocket ? 'long-polling' : 'the WebSocket'}`, async ({
    browser,
    request,
  }) => {
    const [flight] = await flightsOn(request, ROUTE.origin, ROUTE.destination, ROUTE.days);
    const [tabA, tabB] = await Promise.all([
      newTab(browser, false),
      newTab(browser, blockWebSocket),
    ]);
    const lockedOnB = waitForReceivedEvent(tabB, 'seat.locked', [flight.id]);
    await openMap(tabB, flight.id, 1);
    await openMap(tabA, flight.id, 1);

    const [seat] = await lockSeats(tabA, 1);
    await expect(
      tabB.getByRole('button', { name: `${seat}, bloqueado por otro pasajero` }),
    ).toBeVisible();
    await expect(
      Promise.race([
        lockedOnB.then(() => 'received'),
        new Promise((resolve) => setTimeout(() => resolve('missed'), 5_000)),
      ]),
    ).resolves.toBe('received');

    await tabA
      .getByRole('region', { name: 'Tu selección' })
      .getByRole('button', { name: 'Liberar todos' })
      .click();
    await expect(tabB.getByRole('button', { name: `${seat}, disponible` })).toBeEnabled();
  });
}
