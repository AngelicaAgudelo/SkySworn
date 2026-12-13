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
    await tabA.goto(url);
    await tabB.goto(url);
    const [seat] = await seatNamesAvailable(tabA, 1);
    await expect(tabB.getByRole('button', { name: `${seat}, disponible` })).toBeVisible();

    await tabA.getByRole('button', { name: `${seat}, disponible` }).click();
    await expect(tabA.getByRole('button', { name: `${seat}, seleccionado por ti` })).toBeVisible();

    // Tab B still shows the stale map (no realtime until S5): its click collides.
    await tabB.getByRole('button', { name: `${seat}, disponible` }).click();
    await expect(tabB.getByTestId('toast-region')).toHaveText(
      'Este asiento acaba de ser seleccionado por otro pasajero',
    );
    await expect(
      tabB.getByRole('button', { name: `${seat}, bloqueado por otro pasajero` }),
    ).toBeDisabled();
    await tabB.screenshot({ path: test.info().outputPath('seat-lock-409.png'), fullPage: true });
  });
});
