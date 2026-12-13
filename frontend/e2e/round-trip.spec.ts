import { expect, test } from '@playwright/test';
import { dayFromToday, search, section } from './support/flights';

test.describe('round-trip search', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('shows the outbound and inbound flights in separate sections', async ({ page }) => {
    const departureDate = dayFromToday(2);
    const returnDate = dayFromToday(5);
    await search(page, { origin: 'BOG', destination: 'CTG', departureDate, returnDate });

    const outbound = section(page, 'Vuelos de ida');
    const inbound = section(page, 'Vuelos de vuelta');
    await expect(outbound.getByRole('article')).toHaveCount(4);
    await expect(inbound.getByRole('article')).toHaveCount(3);
    await expect(outbound.getByText('BOG → CTG')).toBeVisible();
    await expect(inbound.getByText('CTG → BOG')).toBeVisible();
    for (const card of await inbound.getByRole('article').all()) {
      await expect(card.getByText('CTG', { exact: true })).toBeVisible();
    }
  });

  test('blocks return dates before the departure', async ({ page }) => {
    await page.getByRole('radio', { name: 'Ida y vuelta' }).click();
    await page.getByLabel('Origen', { exact: true }).selectOption('BOG');
    await page.getByLabel('Destino', { exact: true }).selectOption('CTG');
    await page.getByLabel('Fecha de ida', { exact: true }).fill(dayFromToday(5));

    const returnDate = page.getByLabel('Fecha de regreso', { exact: true });
    await expect(returnDate).toHaveAttribute('min', dayFromToday(5));
    await returnDate.fill(dayFromToday(3));
    await expect(page.getByText('El regreso no puede ser antes de la ida')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buscar vuelos' })).toBeDisabled();
  });

  test('going back to one-way hides the return date and searches one leg', async ({ page }) => {
    await search(page, {
      origin: 'BOG',
      destination: 'CTG',
      departureDate: dayFromToday(2),
      returnDate: dayFromToday(5),
    });
    await page.getByRole('radio', { name: 'Solo ida' }).click();
    await expect(page.getByLabel('Fecha de regreso', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Buscar vuelos' }).click();
    await expect(page.getByRole('heading', { name: 'Vuelos de vuelta' })).toHaveCount(0);
    await expect(section(page, 'Vuelos de ida').getByRole('article')).toHaveCount(4);
  });
});
