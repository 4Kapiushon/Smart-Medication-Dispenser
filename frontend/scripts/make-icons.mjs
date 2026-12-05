// Renders public/favicon.svg into the PNG icons the PWA manifest needs.
// Run once after changing the SVG: node scripts/make-icons.mjs (needs `npx playwright install chromium`).
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const svg = await readFile(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const out = (name) => new URL(`../public/${name}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const browser = await chromium.launch();
const page = await browser.newPage();
async function render(name, size, padding = 0, background = 'transparent') {
  await page.setViewportSize({ width: size, height: size });
  const inner = size - padding * 2;
  await page.setContent(
    `<html><body style="margin:0;background:${background}"><div style="padding:${padding}px">${svg.replace(
      '<svg ',
      `<svg width="${inner}" height="${inner}" `,
    )}</div></body></html>`,
  );
  await page.screenshot({ path: out(name), omitBackground: background === 'transparent' });
}
await render('pwa-192.png', 192);
await render('pwa-512.png', 512);
// maskable: keep the artwork inside the 80% safe zone, on the theme colour
await render('pwa-maskable-512.png', 512, 52, '#1e3a8a');
await render('apple-touch-icon.png', 180, 0, '#1e3a8a');
await browser.close();
console.log('icons written to public/');
