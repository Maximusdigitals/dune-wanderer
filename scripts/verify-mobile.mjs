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

async function makePage(viewport, hasTouch = true) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch, isMobile: hasTouch });
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error' && !/broker\.(hivemq\.com|emqx\.io)/.test(msg.text())) errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return { page, errors };
}

async function pointer(page, type, pointerId, x, y) {
  await page.evaluate(({ type, pointerId, x, y }) => {
    const root = document.getElementById('mobile-controls');
    const target = document.elementFromPoint(x, y) || root;
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId, pointerType: 'touch', isPrimary: pointerId === 11,
      clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
    }));
  }, { type, pointerId, x, y });
}

async function hudCheck(page) {
  return page.evaluate(() => {
    const ids = ['race-card', 'gate-card', 'speed-card', 'minimap', 'mobile-pause', 'mobile-boost', 'mobile-steer'];
    const rects = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      rects[id] = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, display: style.display };
    }
    const cx = innerWidth / 2;
    const cy = innerHeight / 2;
    return {
      viewport: { width: innerWidth, height: innerHeight },
      rects,
      centerCoveredBy: ids.filter((id) => rects[id].display !== 'none' && cx >= rects[id].left && cx <= rects[id].right && cy >= rects[id].top && cy <= rects[id].bottom),
      outside: ids.filter((id) => rects[id].display !== 'none' && (rects[id].left < -1 || rects[id].top < -1 || rects[id].right > innerWidth + 1 || rects[id].bottom > innerHeight + 1)),
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
    };
  });
}

const results = {};

// Portrait phone: fixed SAIL pad, fixed BOOST button, look-only screen,
// look up at a buzzard, sail hidden in first person.
{
  const { page, errors } = await makePage({ width: 390, height: 844 });
  await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: 'screenshots/start-mobile-portrait.png' });
  const startFit = await page.evaluate(() => {
    const els = ['.start-copy', '.controls-card', '#start-button'];
    return {
      enabled: window.__DUNE_MOBILE_CONTROLS__.enabled,
      bodyClass: document.body.classList.contains('mobile-controls-active'),
      note: document.querySelector('.start-note').textContent,
      outside: els.filter((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
      }),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
    };
  });
  await page.tap('#start-button');
  // Headless SwiftShader renders ~1 fps and dt is clamped to 0.05, so a
  // 3.2 s wall-clock countdown would take ~50 s. Fast-forward game time.
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
  await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'racing', null, { timeout: 5000 });
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    pos: window.__DUNE_WANDERER__?.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__?.player.heading,
    speed: window.__DUNE_WANDERER__?.player.speed,
    sailVisible: window.__DUNE_WANDERER__?.player.sail.visible,
    steerRect: document.getElementById('mobile-steer').getBoundingClientRect().toJSON(),
    boostRect: document.getElementById('mobile-boost').getBoundingClientRect().toJSON(),
  }));
  const steerCenter = { x: before.steerRect.left + before.steerRect.width / 2, y: before.steerRect.top + before.steerRect.height / 2 };
  const boostCenter = { x: before.boostRect.left + before.boostRect.width / 2, y: before.boostRect.top + before.boostRect.height / 2 };

  // 1. Look-only drag in the middle of the screen: turns the head, does
  // not move the boat, does not boost.
  await pointer(page, 'pointerdown', 10, 195, 400);
  await pointer(page, 'pointermove', 10, 150, 300);
  await page.waitForTimeout(350);
  const lookOnly = await page.evaluate(() => ({
    lookYawOffset: window.__DUNE_MOBILE_CONTROLS__.lookYawOffset,
    lookPitchOffset: window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset,
    cameraPitch: window.__DUNE_WANDERER__.getCameraPitch(),
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    moveMagnitude: window.__DUNE_MOBILE_CONTROLS__.moveMagnitude,
    boosts: window.__DUNE_MOBILE_CONTROLS__.boosts,
    speed: window.__DUNE_WANDERER__?.player.speed,
  }));
  await pointer(page, 'pointerup', 10, 150, 300);

  // 2. A touch starting just outside the fixed SAIL pad (to its right)
  // must not steer either, even dragged up hard.
  await pointer(page, 'pointerdown', 10, 158, 780);
  await pointer(page, 'pointermove', 10, 158, 700);
  await page.waitForTimeout(250);
  const nearPad = await page.evaluate(() => ({
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    moveMagnitude: window.__DUNE_MOBILE_CONTROLS__.moveMagnitude,
    speed: window.__DUNE_WANDERER__?.player.speed,
  }));
  await pointer(page, 'pointerup', 10, 158, 700);

  // 3. Fixed SAIL pad only: drag up-right from its centre to sail and steer.
  await pointer(page, 'pointerdown', 11, steerCenter.x, steerCenter.y);
  await pointer(page, 'pointermove', 11, steerCenter.x + 34, steerCenter.y - 54);
  await page.waitForTimeout(250);
  const steerVisible = await page.evaluate(() => ({
    active: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    moveX: window.__DUNE_MOBILE_CONTROLS__.moveX,
    moveY: window.__DUNE_MOBILE_CONTROLS__.moveY,
    magnitude: window.__DUNE_MOBILE_CONTROLS__.moveMagnitude,
  }));
  // SAIL pad is held (live touch state); fast-forward game time instead
  // of waiting on slow headless frames.
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(2.5));
  const sailing = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__?.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__?.player.heading,
    speed: window.__DUNE_WANDERER__?.player.speed,
  }));

  // 4. Fixed BOOST button: tap while steering fires one gust dash.
  await page.evaluate(() => { window.__DUNE_WANDERER__.player.dashCd = 0; });
  await pointer(page, 'pointerdown', 22, boostCenter.x, boostCenter.y);
  await page.waitForTimeout(150);
  await pointer(page, 'pointerup', 22, boostCenter.x, boostCenter.y);
  await page.waitForTimeout(250);
  const boosted = await page.evaluate(() => ({
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    boosts: window.__DUNE_MOBILE_CONTROLS__.boosts,
    dashT: window.__DUNE_WANDERER__?.player.dashT,
    dashCd: window.__DUNE_WANDERER__?.player.dashCd,
    speed: window.__DUNE_WANDERER__?.player.speed,
  }));

  // Release the SAIL pad before the look-only checks, so they measure
  // the look drag alone, not the still-held steering touch.
  await pointer(page, 'pointerup', 11, steerCenter.x + 34, steerCenter.y - 54);
  await page.waitForTimeout(200);
  const steerGone = await page.evaluate(() => ({
    active: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    magnitude: window.__DUNE_MOBILE_CONTROLS__.moveMagnitude,
  }));

  // 5. Look straight up: pitch range must reach a buzzard overhead.
  await pointer(page, 'pointerdown', 23, 195, 400);
  await pointer(page, 'pointermove', 23, 195, 220);
  await page.waitForTimeout(350);
  const lookUp = await page.evaluate(() => ({
    lookPitchOffset: window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset,
    cameraPitch: window.__DUNE_WANDERER__.getCameraPitch(),
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    boosts: window.__DUNE_MOBILE_CONTROLS__.boosts,
  }));
  await pointer(page, 'pointerup', 23, 195, 220);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'screenshots/fp-look-up-buzzard-mobile.png' });
  // Reset the look back to level for the rest of the checks.
  await page.evaluate(() => {
    window.__DUNE_MOBILE_CONTROLS__.lookYawOffset = 0;
    window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset = 0;
  });

  // 6. Stage a gate view: player approaching gate 1 with the gold marker.
  await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    const gate = game.gates[1];
    const prev = game.gates[0];
    game.player.pos.set(prev.x + (gate.x - prev.x) * 0.55, 8, prev.z + (gate.z - prev.z) * 0.55);
    game.player.heading = Math.atan2(gate.x - game.player.pos.x, gate.z - game.player.pos.z);
    game.player.speed = 0;
    game.simulate(0.4);
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/gameplay-mobile-portrait.png' });

  const hud = await hudCheck(page);

  results.portrait = { startFit, before, lookOnly, nearPad, steerVisible, sailing, boosted, lookUp, steerGone, hud, errors };
  await page.close();
}

// Landscape phone gameplay fit.
{
  const { page, errors } = await makePage({ width: 844, height: 390 });
  await page.goto(`${baseUrl}?mobileControls=1&autostart=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1800);
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
  await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'racing', null, { timeout: 5000 });
  const steerCenter = await page.evaluate(() => {
    const r = document.getElementById('mobile-steer').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await pointer(page, 'pointerdown', 11, steerCenter.x, steerCenter.y);
  await pointer(page, 'pointermove', 11, steerCenter.x, steerCenter.y - 54);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'screenshots/gameplay-mobile-landscape.png' });
  const hud = await hudCheck(page);
  const state = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    speed: window.__DUNE_WANDERER__?.player.speed,
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
  }));
  await pointer(page, 'pointerup', 11, steerCenter.x, steerCenter.y - 54);
  results.landscape = { hud, state, errors };
  await page.close();
}

// Kill switch: disabled layer leaves no mobile DOM/class.
{
  const { page, errors } = await makePage({ width: 390, height: 844 });
  await page.goto(`${baseUrl}?mobileControls=0`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  results.killSwitch = await page.evaluate(() => ({
    enabled: window.__DUNE_MOBILE_CONTROLS__.enabled,
    rootExists: !!document.getElementById('mobile-controls'),
    bodyClass: document.body.classList.contains('mobile-controls-active'),
  }));
  results.killSwitch.errors = errors;
  await page.close();
}

await browser.close();
console.log(JSON.stringify(results, null, 2));

const failures = [];
const p = results.portrait;
if (!p.startFit.enabled || !p.startFit.bodyClass) failures.push('mobile layer did not enable when forced');
if (p.startFit.outside.length) failures.push(`portrait start outside viewport: ${p.startFit.outside.join(', ')}`);
if (p.before.mode !== 'playing') failures.push('portrait game did not enter playing mode');
if (p.before.sailVisible) failures.push('sail is still visible while playing in first person');
if (!p.before.steerRect || p.before.steerRect.width < 100) failures.push('fixed SAIL pad missing or too small');
if (!p.before.boostRect || p.before.boostRect.width < 80) failures.push('fixed BOOST button missing or too small');
// Look-only drag: head turns, boat does not move, no boost.
if (!(p.lookOnly.lookYawOffset > 0.15)) failures.push(`look drag did not turn head: yaw offset ${p.lookOnly.lookYawOffset}`);
if (!(p.lookOnly.lookPitchOffset > 0.3)) failures.push(`look drag up did not raise pitch: ${p.lookOnly.lookPitchOffset}`);
if (!(p.lookOnly.cameraPitch > 0.3)) failures.push(`look drag up did not raise camera pitch: ${p.lookOnly.cameraPitch}`);
if (p.lookOnly.joystickActive || p.lookOnly.moveMagnitude !== 0) failures.push('look drag moved the boat');
if (!(p.lookOnly.boosts === 0)) failures.push('look drag boosted');
if (!(p.lookOnly.speed < 1)) failures.push(`look drag built speed: ${p.lookOnly.speed}`);
// Touch starting outside the SAIL pad must not steer.
if (p.nearPad.joystickActive || p.nearPad.moveMagnitude !== 0) failures.push('touch outside SAIL pad steered the boat');
if (!(p.nearPad.speed < 1)) failures.push(`touch outside SAIL pad built speed: ${p.nearPad.speed}`);
// Fixed SAIL pad steers and sails.
if (!p.steerVisible.active || !(p.steerVisible.magnitude > 0.5)) failures.push('fixed SAIL pad did not activate');
if (!(p.sailing.speed > 4)) failures.push(`SAIL pad did not build sail speed: ${p.sailing.speed}`);
const moved = Math.hypot(p.sailing.pos[0] - p.before.pos[0], p.sailing.pos[2] - p.before.pos[2]);
if (!(moved > 2.5)) failures.push(`SAIL pad did not move boat enough: ${moved}`);
if (!(p.sailing.heading < p.before.heading - 0.08)) failures.push(`SAIL pad up-right did not steer right: ${p.before.heading} -> ${p.sailing.heading}`);
// Fixed BOOST button: one tap fires one gust dash while steering is held.
if (!p.boosted.joystickActive) failures.push('SAIL pad released during BOOST tap');
if (!(p.boosted.boosts === 1)) failures.push(`BOOST tap did not register: boosts ${p.boosted.boosts}`);
if (!(p.boosted.dashT > 0.2 && p.boosted.dashCd > 0)) failures.push(`BOOST tap did not fire the gust dash: ${JSON.stringify(p.boosted)}`);
// Look up range: buzzard overhead.
if (!(p.lookUp.lookPitchOffset > 0.6)) failures.push(`look up range too small: pitch offset ${p.lookUp.lookPitchOffset}`);
if (!(p.lookUp.cameraPitch > 0.6)) failures.push(`look up did not raise camera pitch enough: ${p.lookUp.cameraPitch}`);
if (p.lookUp.joystickActive || p.lookUp.boosts !== 1) failures.push('look up drag moved the boat or boosted');
if (p.steerGone.active || p.steerGone.magnitude !== 0) failures.push('SAIL pad did not reset on release');
if (p.hud.centerCoveredBy.length) failures.push(`portrait HUD covers center: ${p.hud.centerCoveredBy.join(', ')}`);
if (p.hud.outside.length) failures.push(`portrait HUD outside viewport: ${p.hud.outside.join(', ')}`);
if (results.landscape.hud.centerCoveredBy.length) failures.push(`landscape HUD covers center: ${results.landscape.hud.centerCoveredBy.join(', ')}`);
if (results.landscape.hud.outside.length) failures.push(`landscape HUD outside viewport: ${results.landscape.hud.outside.join(', ')}`);
if (!results.landscape.state.joystickActive) failures.push('landscape SAIL pad did not activate');
if (results.killSwitch.enabled || results.killSwitch.rootExists || results.killSwitch.bodyClass) failures.push('kill switch did not disable mobile layer');
const allErrors = [...p.errors, ...results.landscape.errors, ...results.killSwitch.errors];
if (allErrors.length) failures.push(`browser errors: ${allErrors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
