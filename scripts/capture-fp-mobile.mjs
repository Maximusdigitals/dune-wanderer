// Mobile portrait first-person screenshot: starts the game on a phone-size
// viewport, sails forward while steering left (rope pull + lean), fires once.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4173/?mobileControls=1&autostart=1&screenshot=1';
const out = process.argv[3] || 'screenshots/fp-gameplay-mobile.png';
const candidates = [
  process.env.CHROMIUM_PATH,
  `${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`,
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`,
].filter(Boolean);
const executablePath = candidates.find((c) => fs.existsSync(c));
if (!executablePath) throw new Error('No Chromium executable found.');

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));
await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(2500);
const state = await page.evaluate(() => {
  const game = window.__DUNE_WANDERER__;
  const mc = window.__DUNE_MOBILE_CONTROLS__;
  // Simulate a left rope pull on the joystick and a hold-fire on the right.
  mc.joystickActive = true;
  mc.moveX = -0.7;
  mc.moveY = -0.6;
  mc.moveMagnitude = 0.9;
  game.player.reload = 0;
  game.simulate(0.6);
  return {
    mode: game.state.mode,
    view: game.getView(),
    speed: game.player.speed,
    steer: game.player.steer,
    stones: game.player.stones,
    pointerLock: document.pointerLockElement?.tagName || null,
  };
});
console.log(JSON.stringify({ state, errors }, null, 2));
await page.waitForTimeout(1200);
await page.screenshot({ path: out });
console.log('wrote', out, fs.statSync(out).size, 'bytes');
await browser.close();
