import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { E2E_API_URL } from './support/env';
import { dayFromToday } from './support/flights';

/** BOG → MDE at 19:45 UTC is the seed's almost full flight (Q6): 116 BOOKED, 4 free. */
async function almostFullFlightId(request: APIRequestContext): Promise<string> {
  const res = await request.get(`${E2E_API_URL}/flights`, {
    params: {
      tripType: 'ONE_WAY',
      origin: 'BOG',
      destination: 'MDE',
      departureDate: dayFromToday(1),
    },
  });
  expect(res.ok()).toBe(true);
  const { outbound } = (await res.json()) as FlightSearchResponseDTO;
  const flight = outbound.find((f) => f.departureTime.endsWith('T19:45:00.000Z'));
  expect(flight).toBeDefined();
  return flight!.id;
}

async function openSeatMap(page: Page, request: APIRequestContext): Promise<void> {
  await page.goto(`/flights/${await almostFullFlightId(request)}/seats`);
  await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
}

test.describe('seat map (read only)', () => {
  test('shows the legend, the cabin with its aisle and the seeded BOOKED seats', async ({
    page,
    request,
  }) => {
    await openSeatMap(page, request);

    const legend = page.getByRole('list', { name: 'Leyenda de asientos' });
    await expect(legend.getByRole('listitem')).toHaveText([
      'Disponible',
      /Seleccionado por ti/,
      'Bloqueado por otro pasajero',
      'Ocupado',
    ]);
    await expect(page.getByRole('heading', { name: 'Business · recargo 80 %' })).toBeVisible();
    await expect(page.getByRole('group', { name: /^Fila \d+$/ })).toHaveCount(20);

    const booked = page.getByRole('button', { name: /, ocupado$/ });
    await expect(booked).toHaveCount(116);
    await expect(booked.first()).toBeDisabled();
    await expect(page.getByRole('button', { name: /, disponible$/ })).toHaveCount(4);

    const row = page.getByRole('group', { name: 'Fila 10' });
    const c = await row.locator('[data-column="C"]').boundingBox();
    const d = await row.locator('[data-column="D"]').boundingBox();
    const b = await row.locator('[data-column="B"]').boundingBox();
    expect(d!.x - (c!.x + c!.width)).toBeGreaterThan(c!.x - (b!.x + b!.width));

    await page.screenshot({ path: test.info().outputPath('seat-map.png'), fullPage: true });
  });

  test('has no WCAG 2 A/AA violations', async ({ page, request }) => {
    await openSeatMap(page, request);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual(
      [],
    );
  });

  test('fits 625 px wide, the width of two windows side by side', async ({ page, request }) => {
    await page.setViewportSize({ width: 625, height: 900 });
    await openSeatMap(page, request);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await page.screenshot({ path: test.info().outputPath('seat-map-625px.png'), fullPage: true });
  });

  test('answers an unknown flight with a way back to the search', async ({ page }) => {
    await page.goto('/flights/5d0c6a8e-3b1f-4c2d-9e8f-7a6b5c4d3e2f/seats');
    await expect(page.getByRole('heading', { name: 'Vuelo no encontrado' })).toBeVisible();
    await page.getByRole('link', { name: 'Volver a la búsqueda' }).click();
    await expect(page.getByRole('button', { name: 'Buscar vuelos' })).toBeVisible();
  });
});
