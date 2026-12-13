import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { dayFromToday, fillSearch, search, section } from './support/flights';

test.describe('one-way search', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('shows skeletons while loading, then the sorted outbound flights', async ({ page }) => {
    await page.route('**/api/flights?*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    const submit = page.getByRole('button', { name: 'Buscar vuelos' });
    await expect(submit).toBeDisabled();

    await fillSearch(page, { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(1) });
    await submit.click();

    await expect(page.getByTestId('flight-card-skeleton').first()).toBeVisible();
    const cards = section(page, 'Vuelos de ida').getByRole('article');
    await expect(cards).toHaveCount(4);
    await expect(page.getByTestId('flight-card-skeleton')).toHaveCount(0);

    const departures = await cards.locator('[data-testid="departure-time"]').allTextContents();
    expect(departures).toEqual([...departures].sort());
    for (const card of await cards.all()) {
      await expect(card.getByText('BOG', { exact: true })).toBeVisible();
      await expect(card.getByTestId('flight-price')).toHaveText(/\$\s?\d/);
      await expect(card.getByRole('button', { name: 'Seleccionar' })).toBeEnabled();
    }
    await expect(page.getByRole('heading', { name: 'Vuelos de vuelta' })).toHaveCount(0);
  });

  test('swaps origin and destination and searches the reverse route', async ({ page }) => {
    await fillSearch(page, { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(1) });
    await page.getByRole('button', { name: 'Invertir origen y destino' }).click();

    await expect(page.getByLabel('Origen', { exact: true })).toHaveValue('MDE');
    await expect(page.getByLabel('Destino', { exact: true })).toHaveValue('BOG');
    await page.getByRole('button', { name: 'Buscar vuelos' }).click();

    const cards = section(page, 'Vuelos de ida').getByRole('article');
    await expect(cards.first()).toBeVisible();
    await expect(cards.first().getByText('MDE', { exact: true })).toBeVisible();
  });

  test('suggests another date or the reverse route when nothing is found', async ({ page }) => {
    await search(page, { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(30) });

    const empty = section(page, 'Vuelos de ida').getByTestId('empty-results');
    await expect(empty).toContainText('No encontramos vuelos');
    await expect(empty).toContainText(/otra fecha/);
    await expect(empty).toContainText(/invertir la ruta/);
  });

  test('has no WCAG 2 A/AA violations on the results page', async ({ page }) => {
    await search(page, { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(1) });
    await expect(section(page, 'Vuelos de ida').getByRole('article').first()).toBeVisible();

    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual(
      [],
    );
  });

  test('stays usable at 640 px wide, the width of two windows side by side', async ({ page }) => {
    await page.setViewportSize({ width: 625, height: 900 });
    await search(page, { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(1) });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    const select = section(page, 'Vuelos de ida').getByRole('button', { name: 'Seleccionar' });
    for (const button of await select.all()) {
      const box = await button.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(625);
    }
    await page.screenshot({ path: test.info().outputPath('results-625px.png'), fullPage: true });
  });
});
