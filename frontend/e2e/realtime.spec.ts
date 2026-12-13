import { expect, test, type Page } from '@playwright/test';
import { dayFromToday, search, section, waitForFeedSubscription } from './support/flights';

const ROUTE = { origin: 'MDE', destination: 'CLO', departureDate: dayFromToday(3) };

async function openFlightsView(page: Page): Promise<void> {
  const subscribed = waitForFeedSubscription(page);
  await page.goto('/');
  await subscribed;
  await page.evaluate(() => {
    (window as unknown as { loadMarker: number }).loadMarker = 1;
  });
  await search(page, ROUTE);
}

async function setStatus(page: Page, flightNumber: string, status: string): Promise<void> {
  const simulator = page.getByRole('group').filter({ hasText: 'Simulador de estado' });
  if ((await simulator.getAttribute('open')) === null) await simulator.locator('summary').click();
  const flight = simulator.getByLabel('Vuelo', { exact: true });
  const flightId = await flight.locator('option', { hasText: flightNumber }).getAttribute('value');
  await flight.selectOption(flightId!);
  await simulator.getByLabel('Estado', { exact: true }).selectOption({ label: status });
  await simulator.getByRole('button', { name: 'Aplicar estado' }).click();
}

test('a status change in one tab updates the other tab live, without reloading', async ({
  browser,
}) => {
  const operator = await (await browser.newContext()).newPage();
  const traveller = await (await browser.newContext()).newPage();
  await openFlightsView(operator);
  await openFlightsView(traveller);

  const firstCard = section(traveller, 'Vuelos de ida').getByRole('article').first();
  const flightNumber = (await firstCard.getAttribute('aria-label'))!.replace('Vuelo ', '');
  const card = section(traveller, 'Vuelos de ida').getByRole('article', {
    name: `Vuelo ${flightNumber}`,
  });
  await expect(card.getByText('A tiempo', { exact: true })).toBeVisible();

  await setStatus(operator, flightNumber, 'Retrasado');
  await expect(card.getByText('Retrasado', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Seleccionar' })).toBeEnabled();
  await expect(card).toHaveAttribute('data-highlighted', 'true');
  await expect(traveller.getByTestId('toast-region')).toHaveText(
    `Vuelo ${flightNumber} ahora está Retrasado`,
  );

  await setStatus(operator, flightNumber, 'Cancelado');
  await expect(card.getByText('Cancelado', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Vuelo cancelado' })).toBeDisabled();

  await setStatus(operator, flightNumber, 'Agotado');
  await expect(card.getByText('Agotado', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Sin cupos' })).toBeDisabled();

  await expect(traveller.getByLabel('Origen', { exact: true })).toHaveValue(ROUTE.origin);
  await expect(traveller.getByLabel('Destino', { exact: true })).toHaveValue(ROUTE.destination);
  await expect(traveller.getByLabel('Fecha de ida', { exact: true })).toHaveValue(
    ROUTE.departureDate,
  );
  const marker = await traveller.evaluate(
    () => (window as unknown as { loadMarker?: number }).loadMarker,
  );
  expect(marker).toBe(1);
  await traveller.screenshot({ path: test.info().outputPath('traveller-sold-out.png') });
});
