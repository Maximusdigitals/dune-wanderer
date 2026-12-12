import { chromium } from 'playwright-core';
import fs from 'node:fs';
const baseUrl = process.argv[2] || 'http://127.0.0.1:4173/';
const exe = process.env.CHROMIUM_PATH || `${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`;
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox','--use-gl=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(1500);
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.selectTrack('oasis-loop'); g.startGame(); g.simulate(4);
  g.player.s = 40; g.player.speed = 19; g.resetView(); g.simulate(0.5);
});
fs.mkdirSync('/tmp/runner-frames', { recursive: true });
for (let i = 0; i < 42; i++) {
  await page.evaluate((i) => {
    const g = window.__DUNE_WANDERER__;
    if (i === 8) g.laneChange(1);
    if (i === 16) g.playerJump();
    if (i === 26) g.laneChange(-1);
    if (i === 32) g.gustDash();
    g.simulate(0.14);
  }, i);
  await page.screenshot({ path: `/tmp/runner-frames/f${String(i).padStart(3,'0')}.png` });
}
await browser.close();
console.log('frames done');
