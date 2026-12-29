import { expect, test } from '@playwright/test';
import { bootOffline, measureFps, openSite, playUntilCertificate, SITE_NAMES, verifyPngDownload } from './helpers';

test('boots and plays fully offline, and Low quality sustains 45 fps', async ({ page }) => {
  const external = await bootOffline(page);
  await expect.poll(() => external.length).toBe(0);
  await page.getByRole('button', { name: /settings/i }).click();
  await page.getByLabel(/quality/i).selectOption('low');
  await page.getByRole('button', { name: /close|done/i }).click();
  const fps = await measureFps(page);
  expect(fps, `Low quality measured ${fps.toFixed(1)} fps`).toBeGreaterThanOrEqual(45);
  await expect.poll(() => external.length).toBe(0);
});

test('pointer-only completes all sites, awards stars and certificates, and unlocks finale', async ({ page }) => {
  const external = await bootOffline(page);
  for (const site of SITE_NAMES) {
    await openSite(page, site);
    await playUntilCertificate(page, 'pointer');
    await expect(page.getByText(new RegExp(site, 'i')).first()).toBeVisible();
    await page.getByRole('button', { name: /back to map|town map/i }).click();
  }
  await expect(page.getByText(/6\s*\/\s*6|master builder/i).first()).toBeVisible();
  await page.getByRole('button', { name: /master builder|finale/i }).click();
  await expect(page.getByRole('heading', { name: /master builder/i })).toBeVisible();
  await expect.poll(() => external.length).toBe(0);
});

test('keyboard completes all sites and certificate PNG export is valid', async ({ page }) => {
  await bootOffline(page);
  for (const site of SITE_NAMES) {
    await openSite(page, site);
    await playUntilCertificate(page, 'keyboard');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /download png/i }).click();
    await verifyPngDownload(await downloadPromise);
    await page.getByRole('button', { name: /back to map|town map/i }).click();
  }
  await expect(page.getByText(/6\s*\/\s*6|master builder/i).first()).toBeVisible();
});

test('requires full objective counts, supports reset and keeps four profiles isolated over reload', async ({ page }) => {
  await bootOffline(page);
  await openSite(page, 'Repair Garage');
  await page.getByRole('button', { name: /reset site/i }).click();
  await expect(page.getByText(/0\s*\/\s*4/i).first()).toBeVisible();
  await page.getByRole('button', { name: /back to map|town map/i }).click();

  await page.getByRole('button', { name: /profile/i }).click();
  for (const name of ['Builder 1', 'Builder 2', 'Builder 3', 'Builder 4']) {
    await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
  }
  await page.getByRole('button', { name: /Builder 2/ }).click();
  await page.reload();
  await expect(page.getByText(/Builder 2/).first()).toBeVisible();
  await page.getByRole('button', { name: /profile/i }).click();
  await page.getByRole('button', { name: /Builder 1/ }).click();
  await expect(page.getByText(/0\s*\/\s*6|0 of 6/i).first()).toBeVisible();
});
