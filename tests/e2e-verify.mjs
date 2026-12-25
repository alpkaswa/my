import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright');

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';

async function run() {
  const browser = await chromium.launch({ headless: true });

  const pageErrors = [];
  const consoleErrors = [];

  try {
    // 1. Desktop Viewport Verification (1440x900)
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desktopCtx.newPage();

    page.on('pageerror', (err) => pageErrors.push(`desktop pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (!text.includes('WebSocket') && !text.includes('ERR_CONNECTION_REFUSED')) {
          consoleErrors.push(`desktop console.error: ${text}`);
        }
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForSelector('header', { timeout: 10000 });

    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert.equal(desktopOverflow, false, 'Desktop layout must not horizontally overflow');

    // Theme toggle switches .dark class cleanly
    const initialDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    const themeBtn = page.getByRole('button', {
      name: initialDark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối',
    });
    await themeBtn.click();
    const afterToggleDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark')
    );
    assert.equal(afterToggleDark, !initialDark, 'Theme toggle must flip dark mode class');

    // Radix Sheet Reading Settings Drawer opens & closes with Escape
    const readingBtn = page.getByRole('button', { name: 'Cài đặt chữ & đọc' }).first();
    await readingBtn.click();
    const readingDialog = page.getByRole('dialog');
    await readingDialog.waitFor({ state: 'visible', timeout: 5000 });
    await page.keyboard.press('Escape');
    await readingDialog.waitFor({ state: 'hidden', timeout: 5000 });

    // Music Playlist popover opens
    const playlistBtn = page.getByRole('button', { name: /Danh sách/i }).first();
    await playlistBtn.click();
    await page.getByText('Thư viện nhạc chung').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Thu gọn' }).first().click();

    // Verify key routes render without runtime errors
    for (const label of ['Cộng đồng', 'Cảm xúc', 'Kỷ niệm', 'Trang chủ']) {
      await page.getByRole('button', { name: label }).first().click();
      await page.waitForTimeout(180);
      const routeOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      assert.equal(routeOverflow, false, `Desktop route "${label}" must not overflow horizontally`);
    }

    await desktopCtx.close();

    // 2. Mobile Viewport Verification (390x844)
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();

    mobilePage.on('pageerror', (err) => pageErrors.push(`mobile pageerror: ${err.message}`));

    await mobilePage.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await mobilePage.locator('header:visible').first().waitFor({ state: 'visible', timeout: 10000 });

    const mobileOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert.equal(mobileOverflow, false, 'Mobile layout must not horizontally overflow');

    // Verify mobile reading panel trigger opens & closes on mobile
    await mobilePage.getByRole('button', { name: 'Cài đặt chữ' }).click();
    const mobileReadingDialog = mobilePage.getByRole('dialog');
    await mobileReadingDialog.waitFor({ state: 'visible', timeout: 5000 });
    await mobilePage.keyboard.press('Escape');
    await mobileReadingDialog.waitFor({ state: 'hidden', timeout: 5000 });

    await mobileCtx.close();

    assert.equal(pageErrors.length, 0, `Unexpected page errors:\n${pageErrors.join('\n')}`);
    assert.equal(consoleErrors.length, 0, `Unexpected console errors:\n${consoleErrors.join('\n')}`);

    console.log('E2E UI verification passed cleanly across desktop & mobile viewports.');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
