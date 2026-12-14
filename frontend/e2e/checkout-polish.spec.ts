import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, expectNotObscured } from './support/axe';
import { cardTitle, flightsOn, lockSeats, openMap } from './support/booking';
import { E2E_API_URL } from './support/env';
import { dayFromToday, search, waitForFeedSubscription } from './support/flights';

/** Routes and days no other spec uses: the purchase books seats, the toast case changes a status. */
const CHECKOUT = { origin: 'CLO', destination: 'BOG', days: 14 };
const TOAST = { origin: 'MDE', destination: 'BOG', days: 4 };

const summary = (page: Page) => page.getByRole('region', { name: 'Resumen de compra' });
const payButton = (page: Page) => page.getByRole('button', { name: 'Confirmar y pagar' });

test.describe('checkout and ticket polish (HU3 S5)', () => {
  test('summary in view at 640 px, missing-field hint, visible focus and axe WCAG 2 A/AA on the checkout and the ticket at 1280 and 640 px', async ({
    page,
    request,
  }) => {
    const [flight] = await flightsOn(request, CHECKOUT.origin, CHECKOUT.destination, CHECKOUT.days);
    await page.setViewportSize({ width: 1280, height: 900 });
    await openMap(page, flight.id, 2);
    const seats = await lockSeats(page, 2);
    await page
      .getByRole('region', { name: 'Tu selección' })
      .getByRole('button', { name: 'Continuar al pago' })
      .click();
    await expect(page.getByRole('heading', { name: 'Completa tu compra' })).toBeVisible();

    // 1280 px: empty form, the disabled button says what is missing.
    await expect(payButton(page)).toBeDisabled();
    const hint = summary(page).getByRole('button', { name: 'Faltan 9 datos' });
    await expect(hint).toBeVisible();
    await expect(payButton(page)).toHaveAccessibleDescription('Faltan 9 datos');
    await expect(summary(page).getByRole('timer')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.screenshot({ path: test.info().outputPath('checkout-empty-1280px.png') });

    // The hint reveals every error and focuses the first missing field, with a visible outline.
    await hint.click();
    const firstName = page
      .getByRole('region', { name: cardTitle(seats[0]) })
      .getByLabel('Nombre completo');
    await expect(firstName).toBeFocused();
    await expect(firstName).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('CVV')).toHaveAttribute('aria-invalid', 'true');
    const outline = await firstName.evaluate((el) => {
      const style = getComputedStyle(el);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThanOrEqual(2);
    await expectNoAxeViolations(page);
    await page.screenshot({
      path: test.info().outputPath('checkout-errors-1280px.png'),
      fullPage: true,
    });

    // 640 px: the summary (countdown, total and button) stays in view while the form scrolls,
    // and keyboard focus never lands under it.
    await page.setViewportSize({ width: 640, height: 900 });
    await expectNoAxeViolations(page);
    await firstName.focus();
    await page.screenshot({ path: test.info().outputPath('checkout-focus-640px.png') });
    for (let i = 0; i < 12; i += 1) {
      const focused = page.locator(':focus');
      if (await focused.evaluate((el) => el.tagName === 'INPUT' && el.closest('main') !== null)) {
        await expectNotObscured(page, focused, summary(page));
        await expect(summary(page)).toBeInViewport();
      }
      await page.keyboard.press('Tab');
    }
    await expect(summary(page).getByRole('timer')).toBeInViewport();
    await expect(summary(page).getByTestId('checkout-total')).toBeInViewport();
    await expect(payButton(page)).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath('checkout-scrolled-640px.png') });

    for (const [i, seat] of seats.entries()) {
      const card = page.getByRole('region', { name: cardTitle(seat) });
      await card.getByLabel('Nombre completo').fill(`Pasajero ${'AB'[i]}`);
      await card.getByLabel('Número de documento').fill(`CC1032456${i}`);
    }
    await page
      .getByRole('region', { name: cardTitle(seats[0]) })
      .getByRole('radio', { name: '1 maleta' })
      .click();
    await page.getByLabel('Correo de contacto').fill('ana@example.com');
    await page.getByLabel('Titular de la tarjeta').fill('Ana Pérez');
    await page.getByLabel('Número de tarjeta').fill('4242 4242 4242 4242');
    await page.getByLabel('Vencimiento (MM/AA)').fill('12/99');
    await page.getByLabel('CVV').fill('123');
    await expect(summary(page).getByRole('button', { name: /^Falta/ })).toHaveCount(0);
    await expect(payButton(page)).toBeEnabled();
    await expectNoAxeViolations(page);
    await page.screenshot({ path: test.info().outputPath('checkout-complete-640px.png') });

    await payButton(page).click();
    await expect(page).toHaveURL(/\/bookings\/[A-HJ-NP-Z2-9]{6}$/);
    await expect(page.getByRole('heading', { name: 'Compra confirmada', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.screenshot({ path: test.info().outputPath('ticket-640px.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectNoAxeViolations(page);
    await page.screenshot({ path: test.info().outputPath('ticket-1280px.png'), fullPage: true });
  });

  test('at 1280 × 900 the status toast of the flight list covers no flight card', async ({
    page,
    request,
  }) => {
    const flights = await flightsOn(request, TOAST.origin, TOAST.destination, TOAST.days);
    const changed = flights[flights.length - 1];
    await page.setViewportSize({ width: 1280, height: 900 });
    const subscribed = waitForFeedSubscription(page);
    await page.goto('/');
    await subscribed;
    await search(page, {
      origin: TOAST.origin,
      destination: TOAST.destination,
      departureDate: dayFromToday(TOAST.days),
    });

    try {
      const patch = await request.patch(`${E2E_API_URL}/flights/${changed.id}/status`, {
        data: { status: 'DELAYED' },
      });
      expect(patch.ok()).toBe(true);
      const toast = page.getByTestId('toast-region').getByText(/ahora está Retrasado$/);
      await expect(toast).toBeVisible();
      // The toast closes after 4 s: measure it and every card in one synchronous read, before
      // anything slow (a screenshot) can let it disappear and leave a locator waiting forever.
      const covered = await toast.evaluate((element) => {
        const t = element.getBoundingClientRect();
        return [...document.querySelectorAll('article')]
          .filter((card) => {
            const c = card.getBoundingClientRect();
            return t.left < c.right && c.left < t.right && t.top < c.bottom && c.top < t.bottom;
          })
          .map((card) => card.getAttribute('aria-label'));
      });
      await page.screenshot({ path: test.info().outputPath('list-toast-1280x900.png') });
      expect(covered).toEqual([]);
    } finally {
      await request.patch(`${E2E_API_URL}/flights/${changed.id}/status`, {
        data: { status: 'SCHEDULED' },
      });
    }
  });
});
