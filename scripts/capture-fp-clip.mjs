// First-person proof capture: sails forward, steers left (rope pull + view
// lean), holds fire for rapid straight stones, then steers right.
// Captures frames and stitches them into an MP4 with ffmpeg.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const url = process.argv[2] || 'http://127.0.0.1:4173/?autostart=1&screenshot=1';
const frameDir = '/tmp/fp-frames';
const out = process.argv[3] || 'screenshots/fp-clip.mp4';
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
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));
await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(2500);

let frame = 0;
async function snap() {
  await page.screenshot({ path: `${frameDir}/f${String(frame++).padStart(3, '0')}.png` });
}

// Sail forward, steer left with A (rope pull + lean), hold Space to rapid fire.
await page.keyboard.down('KeyW');
await page.keyboard.down('KeyA');
await page.keyboard.down('Space');
const stonesBefore = await page.evaluate(() => window.__DUNE_WANDERER__?.player.stones);
for (let i = 0; i < 16; i++) {
  await page.waitForTimeout(450);
  await snap();
}
await page.keyboard.up('KeyA');
await page.keyboard.down('KeyD');
for (let i = 0; i < 8; i++) {
  await page.waitForTimeout(450);
  await snap();
}
await page.keyboard.up('Space');
await page.keyboard.up('KeyD');
await page.keyboard.up('KeyW');
await snap();

const after = await page.evaluate(() => ({
  mode: window.__DUNE_WANDERER__.state.mode,
  view: window.__DUNE_WANDERER__.getView(),
  speed: window.__DUNE_WANDERER__?.player.speed,
  stones: window.__DUNE_WANDERER__?.player.stones,
  heading: window.__DUNE_WANDERER__?.player.heading,
}));
console.log(JSON.stringify({ frames: frame, stonesBefore, after, errors }, null, 2));
await browser.close();

// 8 fps MP4 from the captured frames.
execSync(
  `ffmpeg -y -loglevel error -framerate 8 -i ${frameDir}/f%03d.png -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${out}`,
  { stdio: 'inherit' },
);
console.log('wrote', out, fs.statSync(out).size, 'bytes');
