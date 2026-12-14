import { test } from '@playwright/test';
import { expectNoAxeViolations } from './support/axe';

// A button that turns enabled fades from a muted to a high-contrast look; mid-fade its colors fail
// WCAG contrast. The audit must wait for the page to settle (checkout-polish flaked on this).
test('the axe audit waits for running transitions instead of measuring mid-fade', async ({
  page,
}) => {
  await page.setContent(`
    <!doctype html>
    <html lang="es">
      <head>
        <title>Transición</title>
        <style>
          body { background: white; font: 16px sans-serif; }
          button { padding: 8px 16px; border: 0; transition: background-color 2s, color 2s; }
          button:disabled { background: rgb(255, 248, 243); color: rgb(89, 89, 102); }
          button:enabled { background: rgb(160, 32, 16); color: white; }
        </style>
      </head>
      <body><main><button disabled>Confirmar y pagar</button></main></body>
    </html>
  `);
  await page.locator('button').evaluate((button: HTMLButtonElement) => {
    button.disabled = false;
  });
  await expectNoAxeViolations(page);
});
