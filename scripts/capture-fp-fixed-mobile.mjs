// Mobile fixed-controls proof capture: holds the fixed SAIL pad to sail
// and steer, holds the fixed FIRE button and glides it to aim while it
// keeps firing, then drags the open screen up to look at a buzzard
// overhead. Captures frames and stitches them into an MP4 with ffmpeg.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const url = process.argv[2] || 'http://127.0.0.1:4173/?mobileControls=1&autostart=1&screenshot=1';
const frameDir = '/tmp/fp-fixed-frames';
const out = process.argv[3] || 'screenshots/fp-fixed-controls-mobile.mp4';
const candidates = [
  process.env.CHROMIUM_PATH,
  `${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`,
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`,
].filter(Boolean);
const executablePath = candidates.find((c) => fs.existsSync(c));
if (!executablePath) throw new Error('No Chromium executable found.');

fs.rmSync(frameDir, { recursive: true, force: true });
fs.mkdirSync(frameDir, { recursive: true });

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

async function pointer(type, id, x, y) {
  await page.evaluate(({ type, id, x, y }) => {
    const target = document.elementFromPoint(x, y) || document.getElementById('mobile-controls');
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', isPrimary: true,
      clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
    }));
  }, { type, id, x, y });
}

let frame = 0;
async function snap() {
  await page.screenshot({ path: `${frameDir}/f${String(frame++).padStart(3, '0')}.png` });
}

const rects = await page.evaluate(() => {
  const s = document.getElementById('mobile-steer').getBoundingClientRect();
  const f = document.getElementById('mobile-fire').getBoundingClientRect();
  return {
    steer: { x: s.left + s.width / 2, y: s.top + s.height / 2 },
    fire: { x: f.left + f.width / 2, y: f.top + f.height / 2 },
    sailVisible: window.__DUNE_WANDERER__?.player.sail.visible,
  };
});
console.log(JSON.stringify({ rects, errors }, null, 2));

// Hold the fixed SAIL pad up-right to sail and steer.
await pointer('pointerdown', 11, rects.steer.x, rects.steer.y);
await pointer('pointermove', 11, rects.steer.x + 30, rects.steer.y - 48);
await page.waitForTimeout(600);
await snap();
// Hold the fixed FIRE button and glide it to aim while it keeps firing.
const stonesBefore = await page.evaluate(() => window.__DUNE_WANDERER__?.player.stones);
await pointer('pointerdown', 22, rects.fire.x, rects.fire.y);
for (let i = 0; i < 10; i++) {
  await pointer('pointermove', 22, rects.fire.x - i * 12, rects.fire.y - i * 14);
  await page.waitForTimeout(400);
  await snap();
}
await pointer('pointerup', 22, rects.fire.x - 108, rects.fire.y - 126);
// Drag the open screen up to look at the sky where buzzards circle.
await pointer('pointerdown', 23, 195, 420);
for (let i = 0; i < 6; i++) {
  await pointer('pointermove', 23, 195, 420 - i * 28);
  await page.waitForTimeout(350);
  await snap();
}
await pointer('pointerup', 23, 195, 252);
await pointer('pointerup', 11, rects.steer.x + 30, rects.steer.y - 48);

const after = await page.evaluate(() => ({
  mode: window.__DUNE_WANDERER__.state.mode,
  view: window.__DUNE_WANDERER__.getView(),
  speed: window.__DUNE_WANDERER__?.player.speed,
  stones: window.__DUNE_WANDERER__?.player.stones,
  sailVisible: window.__DUNE_WANDERER__?.player.sail.visible,
  lookPitchOffset: window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset,
}));
console.log(JSON.stringify({ frames: frame, stonesBefore, after, errors }, null, 2));
await browser.close();

execSync(
  `ffmpeg -y -loglevel error -framerate 8 -i ${frameDir}/f%03d.png -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${out}`,
  { stdio: 'inherit' },
);
console.log('wrote', out, fs.statSync(out).size, 'bytes');
