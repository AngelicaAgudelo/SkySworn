import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { E2E_API_URL } from './support/env';
import { dayFromToday } from './support/flights';

/** BOG → CLO keeps the almost full BOG → MDE flight, which other specs count, untouched. */
async function firstFlightId(request: APIRequestContext, departureDate: string): Promise<string> {
  const res = await request.get(`${E2E_API_URL}/flights`, {
    params: { tripType: 'ONE_WAY', origin: 'BOG', destination: 'CLO', departureDate },
  });
  expect(res.ok()).toBe(true);
  const { outbound } = (await res.json()) as FlightSearchResponseDTO;
  expect(outbound.length).toBeGreaterThan(0);
  return outbound[0].id;
}

async function seatNamesAvailable(page: Page, count: number): Promise<string[]> {
  const available = page.getByRole('button', { name: /, disponible$/ });
  await expect(available.first()).toBeVisible();
  const names = await available.evaluateAll((buttons) =>
    buttons.map((b) => b.getAttribute('aria-label') as string),
  );
  return names.slice(0, count).map((name) => name.replace(/, disponible$/, ''));
}

test.describe('seat locking', () => {
  test('locks 2 of 2 seats, enables "Continuar al pago" and keeps them as mine after F5', async ({
    page,
    request,
  }) => {
    await page.goto(`/flights/${await firstFlightId(request, dayFromToday(2))}/seats?passengers=2`);
    await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
    const panel = page.getByRole('region', { name: 'Tu selección' });
    const continueButton = panel.getByRole('button', { name: 'Continuar al pago' });
    await expect(panel.getByTestId('selection-progress')).toHaveText(
      'Asientos seleccionados: 0 de 2',
    );
    await expect(continueButton).toBeDisabled();

    const [first, second] = await seatNamesAvailable(page, 2);
    for (const seat of [first, second]) {
      await page.getByRole('button', { name: `${seat}, disponible` }).click();
      await expect(
        page.getByRole('button', { name: `${seat}, seleccionado por ti` }),
      ).toBeVisible();
    }

    await expect(panel.getByTestId('selection-progress')).toHaveText(
      'Asientos seleccionados: 2 de 2',
    );
    await expect(panel.getByRole('listitem')).toHaveCount(2);
    await expect(continueButton).toBeEnabled();
    await page.screenshot({ path: test.info().outputPath('seat-lock-2-of-2.png'), fullPage: true });

    await page.reload();

    for (const seat of [first, second]) {
      await expect(
        page.getByRole('button', { name: `${seat}, seleccionado por ti` }),
      ).toBeVisible();
    }
    await expect(panel.getByTestId('selection-progress')).toHaveText(
      'Asientos seleccionados: 2 de 2',
    );
    await expect(continueButton).toBeEnabled();
    await page.screenshot({
      path: test.info().outputPath('seat-lock-after-reload.png'),
      fullPage: true,
    });
  });

  test('another tab sees the seat as locked and its click gets the collision toast', async ({
    browser,
    request,
  }) => {
    const flightId = await firstFlightId(request, dayFromToday(3));
    const url = `/flights/${flightId}/seats?passengers=1`;
    const tabA = await (await browser.newContext()).newPage();
    const tabB = await (await browser.newContext()).newPage();
    // Tab B is cut off from the realtime channel, so its map goes stale and its click collides.
    await tabB.route('**/socket.io/**', (route) => route.abort());
    await tabA.goto(url);
    await tabB.goto(url);
    const [seat] = await seatNamesAvailable(tabA, 1);
    await expect(tabB.getByRole('button', { name: `${seat}, disponible` })).toBeVisible();

    await tabA.getByRole('button', { name: `${seat}, disponible` }).click();
    await expect(tabA.getByRole('button', { name: `${seat}, seleccionado por ti` })).toBeVisible();

    await tabB.getByRole('button', { name: `${seat}, disponible` }).click();
    await expect(tabB.getByTestId('toast-region')).toHaveText(
      'Este asiento acaba de ser seleccionado por otro pasajero',
    );
    await expect(
      tabB.getByRole('button', { name: `${seat}, bloqueado por otro pasajero` }),
    ).toBeDisabled();
    await tabB.screenshot({ path: test.info().outputPath('seat-lock-409.png'), fullPage: true });
  });

  test('releases one seat with ×, another with a click, then the rest with "Liberar todos"', async ({
    page,
    request,
  }) => {
    const flightId = await firstFlightId(request, dayFromToday(4));
    await page.goto(`/flights/${flightId}/seats?passengers=2`);
    const panel = page.getByRole('region', { name: 'Tu selección' });
    const progress = panel.getByTestId('selection-progress');
    const seatButton = (seat: string, state: string) =>
      page.getByRole('button', { name: `${seat}, ${state}` });

    const [first, second] = await seatNamesAvailable(page, 2);
    for (const seat of [first, second]) {
      await seatButton(seat, 'disponible').click();
      await expect(seatButton(seat, 'seleccionado por ti')).toBeVisible();
    }
    await expect(progress).toHaveText('Asientos seleccionados: 2 de 2');
    const seatNumber = (seat: string) => seat.replace(/^Asiento (\w+),.*$/, '$1');

    await panel.getByRole('button', { name: `Liberar asiento ${seatNumber(first)}` }).click();
    await expect(seatButton(first, 'disponible')).toBeEnabled();
    await expect(progress).toHaveText('Asientos seleccionados: 1 de 2');
    await expect(panel.getByRole('listitem')).toHaveCount(1);
    await page.screenshot({
      path: test.info().outputPath('seat-release-1-of-2.png'),
      fullPage: true,
      animations: 'disabled',
    });

    await seatButton(second, 'seleccionado por ti').click();
    await expect(seatButton(second, 'disponible')).toBeEnabled();
    await expect(progress).toHaveText('Asientos seleccionados: 0 de 2');

    for (const seat of [first, second]) {
      await seatButton(seat, 'disponible').click();
      await expect(seatButton(seat, 'seleccionado por ti')).toBeVisible();
    }
    await panel.getByRole('button', { name: 'Liberar todos' }).click();
    for (const seat of [first, second]) {
      await expect(seatButton(seat, 'disponible')).toBeEnabled();
    }
    await expect(progress).toHaveText('Asientos seleccionados: 0 de 2');
    await expect(panel.getByRole('button', { name: 'Liberar todos' })).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath('seat-release-all.png'),
      fullPage: true,
      animations: 'disabled',
    });

    // The server agrees: after F5 nothing is held by this tab.
    await page.reload();
    await expect(seatButton(first, 'disponible')).toBeVisible();
    await expect(seatButton(second, 'disponible')).toBeVisible();
    await expect(progress).toHaveText('Asientos seleccionados: 0 de 2');
  });
});
