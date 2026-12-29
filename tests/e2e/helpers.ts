import { expect, type Download, type Page } from '@playwright/test';

export const SITE_NAMES = ['Repair Garage', 'Rock Quarry', 'Road Builder', 'Skyscraper', 'Snow Plow', 'Gold Mine'] as const;

export async function bootOffline(page: Page): Promise<string[]> {
  const external: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) && !url.protocol.startsWith('data:') && !url.protocol.startsWith('blob:')) external.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /play/i })).toBeVisible();
  await page.getByRole('button', { name: /play/i }).click();
  await expect(page.getByText(/town map|job sites/i).first()).toBeVisible();
  return external;
}

export async function openSite(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(name, 'i') }).first().click();
  await expect(page.getByRole('button', { name: /reset site/i })).toBeVisible();
}

/** Use visible controls only; Space is the keyboard route used by the game. */
export async function playUntilCertificate(page: Page, mode: 'pointer' | 'keyboard'): Promise<void> {
  const certificate = page.getByRole('heading', { name: /certificate/i });
  for (let step = 0; step < 180 && !(await certificate.isVisible().catch(() => false)); step++) {
    if (mode === 'keyboard') {
      await page.keyboard.press(step % 3 === 0 ? 'Space' : step % 2 ? 'ArrowRight' : 'ArrowUp');
    } else {
      const candidates = page.getByRole('button').filter({ hasNotText: /back|reset|download|settings|sound/i });
      const count = await candidates.count();
      let advanced = false;
      for (let i = 0; i < count; i++) {
        const button = candidates.nth(i);
        if (await button.isVisible() && await button.isEnabled()) { await button.click(); advanced = true; break; }
      }
      if (!advanced) await page.keyboard.press('Space');
    }
    await page.waitForTimeout(20);
  }
  await expect(certificate).toBeVisible();
}

export async function verifyPngDownload(download: Download): Promise<void> {
  const path = await download.path();
  expect(path).not.toBeNull();
  const fs = await import('node:fs/promises');
  const bytes = await fs.readFile(path!);
  expect(bytes.byteLength).toBeGreaterThan(32);
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
}

export async function measureFps(page: Page): Promise<number> {
  return page.evaluate(() => new Promise<number>((resolve) => {
    const stamps: number[] = [];
    const sample = (now: number) => {
      stamps.push(now);
      if (stamps.length < 121) requestAnimationFrame(sample);
      else {
        const elapsed = stamps[stamps.length - 1] - stamps[0];
        resolve(elapsed > 0 ? (stamps.length - 1) * 1000 / elapsed : 0);
      }
    };
    requestAnimationFrame(sample);
  }));
}
