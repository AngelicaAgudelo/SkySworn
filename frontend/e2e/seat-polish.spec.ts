import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { E2E_API_URL } from './support/env';
import { dayFromToday, waitForSocketEvent } from './support/flights';

const FLIGHT_JOIN = 'flight.join';

/** Dedicated day on BOG → CLO so this suite does not collide with other locking specs. */
async function flightIdForDay(request: APIRequestContext, offsetDays: number): Promise<string> {
  const res = await request.get(`${E2E_API_URL}/flights`, {
    params: {
      tripType: 'ONE_WAY',
      origin: 'BOG',
      destination: 'CLO',
      departureDate: dayFromToday(offsetDays),
    },
  });
  expect(res.ok()).toBe(true);
  const { outbound } = (await res.json()) as FlightSearchResponseDTO;
  expect(outbound.length).toBeGreaterThan(0);
  return outbound[0].id;
}

async function openMap(page: Page, flightId: string, passengers: number): Promise<void> {
  const joined = waitForSocketEvent(page, FLIGHT_JOIN);
  await page.goto(`/flights/${flightId}/seats?passengers=${passengers}`);
  await expect(page.getByRole('heading', { name: 'Elige tus asientos' })).toBeVisible();
  await joined;
}

async function availableSeatNames(page: Page, count: number): Promise<string[]> {
  const available = page.getByRole('button', { name: /, disponible$/ });
  await expect(available.first()).toBeVisible();
  const names = await available.evaluateAll((buttons) =>
    buttons.map((b) => b.getAttribute('aria-label') as string),
  );
  return names.slice(0, count).map((name) => name.replace(/, disponible$/, ''));
}

const seatButton = (page: Page, seat: string, state: string) =>
  page.getByRole('button', { name: `${seat}, ${state}` });

async function expectNoAxeViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
}

test.describe('seat map polish and accessibility (S7)', () => {
  test('keeps "Tu selección" accessible without scrolling at 625 px and 640 px and renders the seat icon', async ({
    page,
    request,
  }) => {
    const flightId = await flightIdForDay(request, 7);
    await page.setViewportSize({ width: 625, height: 900 });
    await openMap(page, flightId, 2);

    await expect(page.getByTestId('icon-seat')).toBeVisible();

    const panel = page.getByRole('region', { name: 'Tu selección' });
    const continueButton = panel.getByRole('button', { name: 'Continuar al pago' });
    const progress = panel.getByTestId('selection-progress');

    // Without scrolling past the 20 cabin rows, the summary panel and CTA must fit inside the viewport.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    for (const locator of [panel, progress, continueButton]) {
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(900);
    }

    const [first, second] = await availableSeatNames(page, 2);
    for (const seat of [first, second]) {
      await seatButton(page, seat, 'disponible').click();
      await expect(seatButton(page, seat, 'seleccionado por ti')).toBeVisible();
    }

    await expect(panel.getByRole('timer')).toBeVisible();
    await expect(continueButton).toBeEnabled();
    const ctaBox = await continueButton.boundingBox();
    expect(ctaBox!.y + ctaBox!.height).toBeLessThanOrEqual(900);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await page.screenshot({ path: test.info().outputPath('seat-map-narrow-sticky-625px.png') });

    await panel.getByRole('button', { name: 'Liberar todos' }).click();
    await expect(progress).toHaveText('Asientos seleccionados: 0 de 2');
  });

  test('differentiates available seat hover from blocked-by-other peach fill', async ({
    browser,
    request,
  }) => {
    const flightId = await flightIdForDay(request, 7);
    const [tabA, tabB] = await Promise.all([
      (await browser.newContext()).newPage(),
      (await browser.newContext()).newPage(),
    ]);
    await openMap(tabA, flightId, 1);
    await openMap(tabB, flightId, 1);

    const [otherSeat, freeSeat] = await availableSeatNames(tabA, 2);
    await seatButton(tabB, otherSeat, 'disponible').click();
    const blockedOnA = seatButton(tabA, otherSeat, 'bloqueado por otro pasajero');
    await expect(blockedOnA).toBeDisabled();

    const settledBackground = (locator: ReturnType<typeof seatButton>) =>
      locator.evaluate(async (el) => {
        await Promise.all(
          el.getAnimations().map((animation) => animation.finished.catch(() => {})),
        );
        return getComputedStyle(el).backgroundColor;
      });

    const freeOnA = seatButton(tabA, freeSeat, 'disponible');
    const restingBg = await settledBackground(freeOnA);
    const blockedBg = await settledBackground(blockedOnA);

    await freeOnA.hover();
    await expect
      .poll(() => freeOnA.evaluate((el) => getComputedStyle(el).backgroundColor))
      .not.toBe(restingBg);
    const hoverBg = await settledBackground(freeOnA);

    expect(hoverBg).not.toBe(restingBg);
    expect(hoverBg).not.toBe(blockedBg);
    await tabA.screenshot({ path: test.info().outputPath('seat-hover-vs-blocked.png') });

    await tabB
      .getByRole('region', { name: 'Tu selección' })
      .getByRole('button', { name: 'Liberar todos' })
      .click();
    await expect(seatButton(tabA, otherSeat, 'disponible')).toBeEnabled();
  });

  test('passes keyboard navigation, visible focus and axe WCAG 2 A/AA with own seats at 1280 px and 640 px', async ({
    page,
    request,
  }) => {
    const flightId = await flightIdForDay(request, 8);
    await page.setViewportSize({ width: 1280, height: 900 });
    await openMap(page, flightId, 2);

    const [first, second] = await availableSeatNames(page, 2);
    const firstBtn = seatButton(page, first, 'disponible');
    // Move keyboard focus onto the first available seat via Tab from the preceding interactive element.
    await firstBtn.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(firstBtn).toBeFocused();
    const outline = await firstBtn.evaluate((el) => {
      const style = getComputedStyle(el);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThanOrEqual(2);

    await page.keyboard.press('Enter');
    const firstMine = seatButton(page, first, 'seleccionado por ti');
    await expect(firstMine).toHaveAttribute('aria-pressed', 'true');

    await seatButton(page, second, 'disponible').click();
    const panel = page.getByRole('region', { name: 'Tu selección' });
    await expect(panel.getByTestId('selection-progress')).toHaveText(
      'Asientos seleccionados: 2 de 2',
    );
    await expect(panel.getByRole('button', { name: 'Liberar todos' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Continuar al pago' })).toBeEnabled();

    // Full axe audit at desktop (1280 px) with own seats, × buttons, "Liberar todos", timer and enabled CTA.
    await expectNoAxeViolations(page);
    await page.screenshot({ path: test.info().outputPath('seat-map-own-seats-1280px.png') });

    // Full axe audit at narrow viewport (640 px) with the sticky bottom summary panel.
    await page.setViewportSize({ width: 640, height: 900 });
    await expectNoAxeViolations(page);
    await page.screenshot({ path: test.info().outputPath('seat-map-own-seats-640px.png') });

    // Keyboard release on focused own seat.
    await firstMine.focus();
    await page.keyboard.press('Enter');
    await expect(seatButton(page, first, 'disponible')).toHaveAttribute('aria-pressed', 'false');

    await panel.getByRole('button', { name: 'Liberar todos' }).click();
    await expect(panel.getByTestId('selection-progress')).toHaveText(
      'Asientos seleccionados: 0 de 2',
    );
  });
});
