import { chromium } from 'playwright-core';
import fs from 'node:fs';
const exe = [`${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`,
 `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`].find(p=>fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=swiftshader'] });
const out = {};
// Desktop third-person track shots: oasis, cave, storm.
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__DUNE_WANDERER__, null, { timeout: 60000 });
for (const [level, file, legFrac, leg] of [
  ['oasis-loop','screenshots/proof-track-oasis.png',0.2,1],
  ['cave-mouth-run','screenshots/proof-track-cave.png',0.72,1],
  ['storm-grand-prix','screenshots/proof-track-storm.png',0.2,5],
]) {
  const info = await page.evaluate(({level, legFrac, leg}) => {
    const g = window.__DUNE_WANDERER__;
    g.selectTrack(level);
    g.startGame();
    g.simulate(4); // countdown -> racing
    const a = g.gates[leg], b = g.gates[(leg+1)%g.gates.length];
    g.player.pos.set(a.x + (b.x-a.x)*legFrac, 8, a.z + (b.z-a.z)*legFrac);
    g.player.heading = Math.atan2(b.x-a.x, b.z-a.z);
    g.player.speed = 13;
    g.resetView();
    g.simulate(0.4);
    return { visual: g.getTrackVisual(), perf: g.getPerformance() };
  }, {level, legFrac, leg});
  await page.waitForTimeout(900);
  await page.screenshot({ path: file });
  out[level] = info;
}
// Mobile: menu sensitivity, then gameplay with no visible slider.
const mob = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await mob.goto('http://127.0.0.1:4173/?mobileControls=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
await mob.waitForFunction(() => window.__DUNE_WANDERER__, null, { timeout: 60000 });
await mob.waitForTimeout(700);
await mob.screenshot({ path: 'screenshots/proof-menu-sensitivity-mobile.png' });
await mob.evaluate(() => { const g = window.__DUNE_WANDERER__; g.selectTrack('oasis-loop'); g.startGame(); g.simulate(4);
  const a=g.gates[1], b=g.gates[2];
  g.player.pos.set(a.x+(b.x-a.x)*0.3, 8, a.z+(b.z-a.z)*0.3);
  g.player.heading = Math.atan2(b.x-a.x, b.z-a.z); g.player.speed = 17; g.resetView(); g.simulate(0.6); });
await mob.waitForTimeout(900);
out.mobileHud = await mob.evaluate(() => ({
  leanTrack: !!document.getElementById('mobile-lean-track'),
  leanDot: !!document.getElementById('mobile-lean-dot'),
  hint: !!document.getElementById('mobile-swipe-hint'),
  zoneFrac: document.getElementById('mobile-swipe-zone').getBoundingClientRect().height / innerHeight,
  sensitivity: document.getElementById('sensitivity-slider').value,
}));
await mob.screenshot({ path: 'screenshots/proof-mobile-gameplay-no-slider.png' });
await browser.close();
console.log(JSON.stringify(out, null, 2));
