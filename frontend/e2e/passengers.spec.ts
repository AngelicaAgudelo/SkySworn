import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { dayFromToday, fillSearch, search, section } from './support/flights';

/** The seed leaves BOG → MDE at 19:45 UTC (14:45 Colombia) with exactly 4 free seats (Q6). */
const ALMOST_FULL_DEPARTURE = '14:45';
const ALMOST_FULL_FREE_SEATS = 4;

async function setPassengers(page: Page, passengers: number): Promise<void> {
  const add = page.getByRole('button', { name: 'Agregar un pasajero' });
  for (let i = 1; i < passengers; i += 1) await add.click();
  await expect(page.getByTestId('passenger-count')).toHaveText(new RegExp(`^${passengers} `));
}

function departures(page: Page) {
  return section(page, 'Vuelos de ida').getByTestId('departure-time');
}

test.describe('passengers', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('the stepper stays between 1 and 6', async ({ page }) => {
    const remove = page.getByRole('button', { name: 'Quitar un pasajero' });
    const add = page.getByRole('button', { name: 'Agregar un pasajero' });
    await expect(remove).toBeDisabled();
    await setPassengers(page, 6);
    await expect(add).toBeDisabled();
    await remove.click();
    await expect(page.getByTestId('passenger-count')).toHaveText('5 pasajeros');
  });

  test('raising the stepper after a search re-runs it: the almost full flight leaves and the seat map opens for the new count', async ({
    page,
  }) => {
    await setPassengers(page, ALMOST_FULL_FREE_SEATS);
    await search(page, { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(1) });
    await expect(departures(page)).toContainText([ALMOST_FULL_DEPARTURE]);
    await expect(
      section(page, 'Vuelos de ida')
        .getByRole('article')
        .filter({ hasText: ALMOST_FULL_DEPARTURE }),
    ).toContainText(`${ALMOST_FULL_FREE_SEATS} cupos disponibles`);

    const reSearch = page.waitForResponse((response) =>
      response.url().includes(`passengers=${ALMOST_FULL_FREE_SEATS + 1}`),
    );
    await page.getByRole('button', { name: 'Agregar un pasajero' }).click();
    await reSearch;
    await expect(departures(page).first()).toBeVisible();
    await expect(departures(page)).not.toContainText([ALMOST_FULL_DEPARTURE]);
    await page.screenshot({ path: test.info().outputPath('stepper-raised-after-search.png') });

    await section(page, 'Vuelos de ida')
      .getByRole('article')
      .first()
      .getByRole('button', { name: 'Seleccionar' })
      .click();
    await expect(page).toHaveURL(new RegExp(`\\?passengers=${ALMOST_FULL_FREE_SEATS + 1}$`));
    await expect(page.getByTestId('selection-progress')).toHaveText(
      `Asientos seleccionados: 0 de ${ALMOST_FULL_FREE_SEATS + 1}`,
    );
  });

  test('"Seleccionar" opens the seat map of that flight with the passengers', async ({ page }) => {
    await setPassengers(page, 2);
    await search(page, { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(1) });
    await page.screenshot({ path: test.info().outputPath('search-2-passengers.png') });

    const card = section(page, 'Vuelos de ida').getByRole('article').first();
    await card.getByRole('button', { name: 'Seleccionar' }).click();

    await expect(page).toHaveURL(/\/flights\/[0-9a-f-]{36}\/seats\?passengers=2$/);
    await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
    await expect(page.getByTestId('selection-progress')).toHaveText(
      'Asientos seleccionados: 0 de 2',
    );
    await page.screenshot({ path: test.info().outputPath('seat-map-0-of-2.png') });
  });

  test('"Seleccionar" on a return flight opens its own seat map', async ({ page }) => {
    await setPassengers(page, 3);
    await search(page, {
      origin: 'BOG',
      destination: 'MDE',
      departureDate: dayFromToday(1),
      returnDate: dayFromToday(3),
    });
    const card = section(page, 'Vuelos de vuelta').getByRole('article').first();
    await card.getByRole('button', { name: 'Seleccionar' }).click();

    await expect(page).toHaveURL(/\?passengers=3$/);
    await expect(page.getByTestId('flight-summary')).toContainText('MDE → BOG');
    await expect(page.getByTestId('selection-progress')).toHaveText(
      'Asientos seleccionados: 0 de 3',
    );
  });

  test('a malformed passengers count in the URL falls back to 1', async ({ page }) => {
    await search(page, { origin: 'BOG', destination: 'MDE', departureDate: dayFromToday(1) });
    await section(page, 'Vuelos de ida')
      .getByRole('article')
      .first()
      .getByRole('button', { name: 'Seleccionar' })
      .click();
    await expect(page.getByTestId('selection-progress')).toBeVisible();
    await page.goto(page.url().replace('passengers=1', 'passengers=9'));
    await expect(page.getByTestId('selection-progress')).toHaveText(
      'Asientos seleccionados: 0 de 1',
    );
  });

  test('the stepper controls sit centered in their box at 625, 800 and 1366 px', async ({
    page,
  }) => {
    const box = page.getByRole('group', { name: 'Pasajeros' });
    const icon = box.getByTestId('icon-passenger');
    const plusGlyph = box.getByRole('button', { name: 'Agregar un pasajero' }).locator('svg');

    for (const returnDate of [undefined, dayFromToday(3)]) {
      await fillSearch(page, {
        origin: 'BOG',
        destination: 'MDE',
        departureDate: dayFromToday(1),
        returnDate,
      });
      for (const width of [625, 800, 1366]) {
        await page.setViewportSize({ width, height: 900 });
        const [outer, first, last] = await Promise.all(
          [box, icon, plusGlyph].map(async (l) => (await l.boundingBox())!),
        );
        const leftGap = first.x - outer.x;
        const rightGap = outer.x + outer.width - (last.x + last.width);
        const trip = returnDate ? 'round-trip' : 'one-way';
        await page.screenshot({ path: test.info().outputPath(`stepper-${trip}-${width}px.png`) });
        expect.soft(Math.abs(leftGap - rightGap), `${trip} at ${width}px`).toBeLessThanOrEqual(1);
      }
    }
  });

  test('the search bar has no WCAG 2 A/AA violations and fits 625, 800 and 1280 px', async ({
    page,
  }) => {
    await fillSearch(page, {
      origin: 'BOG',
      destination: 'MDE',
      departureDate: dayFromToday(1),
      returnDate: dayFromToday(3),
    });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual(
      [],
    );

    for (const width of [625, 800, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
      await page.screenshot({ path: test.info().outputPath(`search-bar-${width}px.png`) });
    }
  });
});
