import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

/** Resolves once every finite CSS transition and animation has ended; looping ones never do. */
async function settleAnimations(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

/**
 * Full-page axe audit against WCAG 2 A/AA; the failure lists each rule with its targets.
 * It audits the settled page: mid-transition colors (e.g. a button just enabled) fail contrast.
 */
export async function expectNoAxeViolations(page: Page): Promise<void> {
  await settleAnimations(page);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
}

/** WCAG 2.4.11: `field` is fully inside the viewport and above the sticky bar `cover`. */
export async function expectNotObscured(page: Page, field: Locator, cover: Locator): Promise<void> {
  const [fieldBox, coverBox] = await Promise.all([field.boundingBox(), cover.boundingBox()]);
  const viewport = page.viewportSize();
  expect(fieldBox).not.toBeNull();
  expect(coverBox).not.toBeNull();
  expect(fieldBox!.y).toBeGreaterThanOrEqual(0);
  expect(fieldBox!.y + fieldBox!.height).toBeLessThanOrEqual(
    Math.min(coverBox!.y, viewport!.height),
  );
}
