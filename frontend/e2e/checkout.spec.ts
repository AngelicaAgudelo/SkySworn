import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { E2E_API_URL } from './support/env';
import { dayFromToday } from './support/flights';

const EXTRA_BAGGAGE_FEE_COP = 120_000;

/** BOG → CLO on days no other spec locks seats on. */
async function flightIdForDay(request: APIRequestContext, days: number): Promise<string> {
  const res = await request.get(`${E2E_API_URL}/flights`, {
    params: {
      tripType: 'ONE_WAY',
      origin: 'BOG',
      destination: 'CLO',
      departureDate: dayFromToday(days),
    },
  });
  expect(res.ok()).toBe(true);
  const { outbound } = (await res.json()) as FlightSearchResponseDTO;
  expect(outbound.length).toBeGreaterThan(0);
  return outbound[0].id;
}

/** `Asientos (2) $ 1.012.800` → 1012800: the amount after the currency sign. */
async function cop(locator: Locator): Promise<number> {
  const amount = /\$\s*([\d.]+)/.exec((await locator.textContent()) ?? '')?.[1] ?? '';
  return Number(amount.replace(/\./g, ''));
}

async function lockSeats(page: Page, count: number): Promise<string[]> {
  const available = page.getByRole('button', { name: /, disponible$/ });
  await expect(available.first()).toBeVisible();
  const names = (
    await available.evaluateAll((buttons) =>
      buttons.map((b) => b.getAttribute('aria-label') as string),
    )
  )
    .slice(0, count)
    .map((name) => name.replace(/, disponible$/, ''));
  for (const name of names) {
    await page.getByRole('button', { name: `${name}, disponible` }).click();
    await expect(page.getByRole('button', { name: `${name}, seleccionado por ti` })).toBeVisible();
  }
  // "Asiento 3A, Business" → "3A — Business", the title of its checkout card.
  return names.map((name) => name.replace(/^Asiento (\w+), (\w+)$/, '$1 — $2'));
}

test.describe('checkout (HU3 S1)', () => {
  test('locks 2 of 2 → "Continuar al pago" → 2 passenger cards, baggage and a live total that survive F5', async ({
    page,
    request,
  }) => {
    const flightId = await flightIdForDay(request, 11);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/flights/${flightId}/seats?passengers=2`);
    const cards = await lockSeats(page, 2);
    const mapPanel = page.getByRole('region', { name: 'Tu selección' });
    const mapTotal = await cop(mapPanel.getByTestId('selection-total'));

    await mapPanel.getByRole('button', { name: 'Continuar al pago' }).click();

    await expect(page).toHaveURL(`/flights/${flightId}/checkout?passengers=2`);
    await expect(page.getByRole('heading', { name: 'Completa tu compra' })).toBeVisible();
    await expect(page.getByRole('timer')).toHaveText(/^\d{2}:\d{2}$/);
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(cards);
    const summary = page.getByRole('region', { name: 'Resumen de compra' });
    const total = summary.getByTestId('checkout-total');
    expect(await cop(summary.getByTestId('seats-subtotal'))).toBe(mapTotal);
    expect(await cop(total)).toBe(mapTotal);

    const first = page.getByRole('region', { name: cards[0] });
    await expect(first.getByTestId('icon-luggage')).toBeVisible();
    await expect(first.getByTestId('baggage-fee')).toContainText('120.000 por maleta de 23 kg');
    await first.getByRole('radio', { name: '2 maletas' }).click();
    await expect.poll(() => cop(total)).toBe(mapTotal + 2 * EXTRA_BAGGAGE_FEE_COP);
    await page
      .getByRole('region', { name: cards[1] })
      .getByRole('radio', { name: '1 maleta' })
      .click();
    await expect.poll(() => cop(total)).toBe(mapTotal + 3 * EXTRA_BAGGAGE_FEE_COP);
    await expect(page.getByRole('note')).toHaveText(
      'Pago simulado — no se realizará ningún cargo real',
    );
    await expect(summary.getByRole('button', { name: 'Confirmar y pagar' })).toBeDisabled();
    await page.screenshot({ path: test.info().outputPath('checkout-1280px.png'), fullPage: true });

    await page.setViewportSize({ width: 640, height: 900 });
    await page.screenshot({ path: test.info().outputPath('checkout-640px.png'), fullPage: true });

    await page.reload();

    await expect(page.getByRole('heading', { name: 'Completa tu compra' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(cards);
    expect(await cop(total)).toBe(mapTotal);
    await page.screenshot({
      path: test.info().outputPath('checkout-after-reload-640px.png'),
      fullPage: true,
    });
  });

  test('a tab without locks on the flight gets the empty state and goes back to the map', async ({
    page,
    request,
  }) => {
    const flightId = await flightIdForDay(request, 12);
    await page.goto(`/flights/${flightId}/checkout?passengers=3`);

    await expect(
      page.getByRole('heading', { name: 'No tienes asientos reservados en este vuelo' }),
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('checkout-empty.png') });
    await page.getByRole('link', { name: 'Volver al mapa de asientos' }).click();

    await expect(page).toHaveURL(`/flights/${flightId}/seats?passengers=3`);
    await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
  });
});
