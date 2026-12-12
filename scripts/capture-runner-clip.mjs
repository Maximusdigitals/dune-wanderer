// Proof clip frames: clean straight, lane change, ramp launch through an
// aerial gold ring. Assemble with ffmpeg into screenshots/proof-runner-clip.mp4.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const baseUrl = process.argv[2] || 'http://127.0.0.1:4173/';
const exe = process.env.CHROMIUM_PATH || `${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`;
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox','--use-gl=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(1500);
const staged = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.selectTrack('glass-dunes-sprint'); g.startGame(); g.simulate(4);
  const ramp = g.getObstacles().find((o) => o.type === 'ramp');
  g.player.s = ramp.s - 55; g.player.speed = 23;
  g.player.lane = ramp.lane === 1 ? -1 : 1;
  g.player.lateral = g.player.lane * 4.2; g.player.lateralVel = 0;
  g.player.boostMeter = 70; g.player.invulnT = 5;
  g.resetView(); g.simulate(0.3);
  return { rampS: ramp.s, rampLane: ramp.lane, startLane: g.player.lane };
});
console.log('staged', staged);
fs.mkdirSync('/tmp/runner-frames', { recursive: true });
for (let i = 0; i < 48; i++) {
  await page.evaluate((i) => {
    const g = window.__DUNE_WANDERER__;
    if (i === 10) g.laneChange(stagedDir(g));
    function stagedDir(g) { return g.player.lane < 0 ? 1 : -1; }
    g.simulate(0.12);
  }, i);
  await page.screenshot({ path: `/tmp/runner-frames/f${String(i).padStart(3,'0')}.png` });
}
const end = await page.evaluate(() => ({ rings: window.__DUNE_WANDERER__.player.rings, s: window.__DUNE_WANDERER__.player.s }));
console.log('end', end);
await browser.close();
console.log('frames done');
