import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { E2E_API_URL } from './support/env';
import { dayFromToday } from './support/flights';

/** BOG → CLO on a day no other spec uses: a purchase books its seats for the rest of the run (X8). */
const BOOKING_DAY = 13;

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

/** Locks the first `count` available seats and returns their labels, e.g. `Asiento 1A, Business`. */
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
  return names;
}

/** `Asiento 3A, Business` → `3A — Business`, the title of its checkout card. */
const cardTitle = (name: string) => name.replace(/^Asiento (\w+), (\w+)$/, '$1 — $2');

test.describe('purchase and digital ticket (HU3 S2)', () => {
  test('locks → checkout with 1 bag → pays with 4242… → ticket with PNR → F5 keeps it → seats BOOKED', async ({
    page,
    request,
  }) => {
    const flightId = await flightIdForDay(request, BOOKING_DAY);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/flights/${flightId}/seats?passengers=2`);
    const seats = await lockSeats(page, 2);
    await page
      .getByRole('region', { name: 'Tu selección' })
      .getByRole('button', { name: 'Continuar al pago' })
      .click();
    await expect(page.getByRole('heading', { name: 'Completa tu compra' })).toBeVisible();

    const [first, second] = seats.map((name) =>
      page.getByRole('region', { name: cardTitle(name) }),
    );
    await first.getByLabel('Nombre completo').fill('Ana Pérez');
    await first.getByLabel('Número de documento').fill('1032456789');
    await first.getByRole('radio', { name: '1 maleta' }).click();
    await second.getByLabel('Nombre completo').fill('Luis Gómez');
    await second.getByLabel('Número de documento').fill('AB12345');
    await page.getByLabel('Correo de contacto').fill('ana@example.com');
    await page.getByLabel('Titular de la tarjeta').fill('Ana Pérez');
    await page.getByLabel('Número de tarjeta').fill('4242 4242 4242 4242');
    await page.getByLabel('Vencimiento (MM/AA)').fill('12/99');
    await page.getByLabel('CVV').fill('123');
    const summary = page.getByRole('region', { name: 'Resumen de compra' });
    const total = (await summary.getByTestId('checkout-total').textContent())?.replace(
      /^Total\s*/,
      '',
    );

    const booked = page.waitForResponse(
      (res) => res.url().endsWith('/api/bookings') && res.request().method() === 'POST',
    );
    await summary.getByRole('button', { name: 'Confirmar y pagar' }).click();
    const response = await booked;
    expect(response.status()).toBe(201);
    const headers = response.request().headers();
    expect(headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(headers['x-session-id']).toMatch(/^[0-9a-f-]{36}$/);

    await expect(page).toHaveURL(/\/bookings\/[A-HJ-NP-Z2-9]{6}$/);
    const pnr = page.url().split('/').pop() as string;

    async function expectTicket() {
      await expect(
        page.getByRole('heading', { name: 'Compra confirmada', level: 1 }),
      ).toBeVisible();
      await expect(page.getByTestId('pnr-code')).toHaveText(pnr);
      const passengers = page.getByRole('region', { name: 'Pasajeros' }).getByRole('listitem');
      await expect(passengers).toHaveCount(2);
      await expect(passengers.nth(0)).toContainText(cardTitle(seats[0]));
      await expect(passengers.nth(0)).toContainText('Ana Pérez');
      await expect(passengers.nth(0)).toContainText('1 maleta adicional');
      await expect(passengers.nth(0).getByTestId('icon-luggage')).toBeVisible();
      await expect(passengers.nth(1)).toContainText('Luis Gómez');
      await expect(page.getByTestId('booking-card')).toHaveText('VISA •••• 4242');
      await expect(page.getByTestId('booking-total')).toContainText(total as string);
    }

    await expectTicket();
    await page.screenshot({ path: test.info().outputPath('ticket-1280px.png'), fullPage: true });
    await page.setViewportSize({ width: 640, height: 900 });
    await page.screenshot({ path: test.info().outputPath('ticket-640px.png'), fullPage: true });

    await page.reload();

    await expectTicket();
    await page.screenshot({
      path: test.info().outputPath('ticket-after-reload-640px.png'),
      fullPage: true,
    });

    await page.goto(`/flights/${flightId}/seats?passengers=2`);
    for (const name of seats) {
      await expect(page.getByRole('button', { name: `${name}, ocupado` })).toBeDisabled();
    }
  });
});
