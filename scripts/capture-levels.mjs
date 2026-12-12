// Proof capture for the leveling build: minimal home, single player
// level select with locks, tutorial third-person start, oasis level,
// cave level, multiplayer zone, and a short bottom-swipe steering clip.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const baseUrl = process.argv[2] || 'http://127.0.0.1:4173/';
const candidates = [
  process.env.CHROMIUM_PATH,
  `${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`,
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`,
].filter(Boolean);
const executablePath = candidates.find((candidate) => fs.existsSync(candidate));
if (!executablePath) throw new Error('No Chromium executable found. Set CHROMIUM_PATH.');

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'],
});
fs.mkdirSync('screenshots', { recursive: true });

async function stageRace(page, levelId, shot) {
  await page.evaluate((id) => {
    const g = window.__DUNE_WANDERER__;
    g.setUnlockedLevel(10);
    g.showZone('single');
    document.querySelector(`[data-level="${id}"]`)?.click();
    g.simulate(4); // countdown -> racing
    const gate = g.gates[1];
    const prev = g.gates[0];
    g.player.pos.set(prev.x + (gate.x - prev.x) * 0.5, 8, prev.z + (gate.z - prev.z) * 0.5);
    g.player.heading = Math.atan2(gate.x - g.player.pos.x, gate.z - g.player.pos.z);
    g.player.speed = 15;
    g.resetView();
    g.simulate(0.8);
  }, levelId);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `screenshots/${shot}` });
  console.log(shot, await page.evaluate(() => ({
    track: window.__DUNE_WANDERER__.getTrack().id,
    view: window.__DUNE_WANDERER__.getView(),
  })));
}

// Stills on a phone portrait viewport, fresh save.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'screenshots/proof-home-mobile.png' });
  await page.tap('#open-single');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'screenshots/proof-levels-locked-mobile.png' });
  await page.tap('[data-level="tutorial-camp-run"]');
  await page.evaluate(() => {
    const g = window.__DUNE_WANDERER__;
    g.simulate(4);
    g.player.speed = 13;
    g.resetView();
    g.simulate(0.8);
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'screenshots/proof-tutorial-third-person.png' });
  await stageRace(page, 'oasis-loop', 'proof-oasis-level.png');
  await stageRace(page, 'cave-mouth-run', 'proof-cave-level.png');
  await page.evaluate(() => window.__DUNE_WANDERER__.showZone('multi'));
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'screenshots/proof-multiplayer-zone-mobile.png' });
  await page.close();
}

// Short clip: home -> single player -> tutorial, bottom swipe right
// then left, boat tilts and steers behind the sail. Frames stitched
// with ffmpeg (recordVideo is unreliable in this headless shell).
{
  const { execSync } = await import('node:child_process');
  const frameDir = 'screenshots/video/frames';
  fs.mkdirSync(frameDir, { recursive: true });
  for (const f of fs.readdirSync(frameDir)) fs.unlinkSync(`${frameDir}/${f}`);
  let frame = 0;
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const snap = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      await page.screenshot({ path: `${frameDir}/f${String(frame++).padStart(3, '0')}.png` });
    }
  };
  await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1600);
  await snap(6);
  await page.tap('#open-single');
  await page.waitForTimeout(600);
  await snap(6);
  await page.tap('[data-level="tutorial-camp-run"]');
  await page.evaluate(() => { window.__DUNE_WANDERER__.simulate(4); window.__DUNE_WANDERER__.player.speed = 14; });
  await page.waitForTimeout(400);
  await snap(4);
  const swipe = async (fromX, toX) => {
    await page.evaluate(({ fromX, toX }) => {
      const zone = document.getElementById('mobile-swipe-zone');
      const fire = (type, x) => zone.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 21, pointerType: 'touch', isPrimary: true,
        clientX: x, clientY: 760, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      }));
      fire('pointerdown', fromX);
      fire('pointermove', toX);
    }, { fromX, toX });
    for (let i = 0; i < 10; i++) {
      await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.3));
      await snap(1);
    }
    await page.evaluate(() => {
      document.getElementById('mobile-swipe-zone').dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, cancelable: true, pointerId: 21, pointerType: 'touch', isPrimary: true,
        clientX: 195, clientY: 760, button: 0, buttons: 0,
      }));
    });
  };
  await swipe(140, 270); // lean right
  await swipe(270, 120); // lean left
  await snap(4);
  await page.close();
  execSync(`ffmpeg -y -framerate 8 -i ${frameDir}/f%03d.png -c:v libx264 -pix_fmt yuv420p -movflags +faststart screenshots/levels-swipe-clip.mp4`, { stdio: 'inherit' });
  console.log('clip frames:', frame);
}
await browser.close();
