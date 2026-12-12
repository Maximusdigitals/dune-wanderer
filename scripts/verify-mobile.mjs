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

// No sideways overflow, and every named element fits inside the width.
async function fitCheck(page, selectors) {
  return page.evaluate((sels) => {
    const outside = [];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) { outside.push(`${sel} missing`); continue; }
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.left < -1 || r.right > innerWidth + 1) outside.push(`${sel} ${Math.round(r.left)}..${Math.round(r.right)} vs ${innerWidth}`);
    }
    return {
      viewport: { width: innerWidth, height: innerHeight },
      outside,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
    };
  }, selectors);
}

async function hudCheck(page) {
  return page.evaluate(() => {
    const ids = ['race-card', 'gate-card', 'speed-card', 'minimap', 'mobile-pause'];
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
    };
  });
}

const results = {};

// Portrait phone: minimal home, zones, locks, sensitivity, bottom-swipe
// steering with auto-sail, no toggle pads, third-person camera.
{
  const { page, errors } = await makePage({ width: 390, height: 844 });
  await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: 'screenshots/home-mobile-portrait.png' });
  const home = await page.evaluate(() => ({
    enabled: window.__DUNE_MOBILE_CONTROLS__.enabled,
    bodyClass: document.body.classList.contains('mobile-controls-active'),
    single: document.getElementById('open-single')?.textContent,
    multi: !!document.getElementById('open-multi'),
    sensitivity: document.getElementById('sensitivity-slider')?.value,
    sensitivityLabel: document.getElementById('sensitivity-value')?.textContent,
    levelListVisible: !!document.getElementById('level-list')?.offsetParent,
    onlineVisible: !!document.getElementById('online-list')?.offsetParent,
    codeVisible: !!document.getElementById('mp-code')?.offsetParent,
    progress: document.getElementById('home-progress')?.textContent,
    unlocked: window.__DUNE_WANDERER__.getUnlockedLevel(),
    pads: !!document.getElementById('mobile-steer') || !!document.getElementById('mobile-boost'),
  }));
  const homeFit = await fitCheck(page, ['.start-copy', '#open-single', '#open-multi', '.sensitivity-box', '#sensitivity-slider']);

  // Sensitivity slider: set 140%, applies immediately and persists.
  await page.evaluate(() => {
    const slider = document.getElementById('sensitivity-slider');
    slider.value = '140';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const sensitivityHigh = await page.evaluate(() => ({
    value: window.__DUNE_WANDERER__.getSensitivity(),
    label: document.getElementById('sensitivity-value').textContent,
    saved: localStorage.getItem('dune-wanderer-steering-sensitivity'),
    pauseSlider: document.getElementById('pause-sensitivity-slider').value,
  }));
  // Back to the gentle default for the steering checks below.
  await page.evaluate(() => {
    const slider = document.getElementById('sensitivity-slider');
    slider.value = '75';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // Multiplayer zone fits and holds the lobby, then back home.
  await page.tap('#open-multi');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/multiplayer-zone-mobile.png' });
  const multiFit = await fitCheck(page, ['.zone-copy', '#mp-panel', '#mp-name', '#mp-track-select', '#mp-create', '#mp-code', '#online-list', '#online-request-all']);
  const multi = await page.evaluate(() => ({
    zone: window.__DUNE_WANDERER__.getZone(),
    levelOptions: document.getElementById('mp-track-select').options.length,
    online: !!document.getElementById('online-list'),
  }));
  await page.tap('#multi-screen [data-back-home]');
  await page.waitForTimeout(300);

  // Single Player zone: tutorial start-here, 10 locked, fits portrait.
  await page.tap('#open-single');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/single-player-levels-mobile.png' });
  const singleFit = await fitCheck(page, ['.zone-copy', '#level-list', '[data-level="tutorial-camp-run"]', '[data-level="storm-grand-prix"]', '.controls-card']);
  const single = await page.evaluate(() => ({
    zone: window.__DUNE_WANDERER__.getZone(),
    cards: document.querySelectorAll('.level-card').length,
    locked: document.querySelectorAll('.level-card.locked').length,
    tutorial: document.querySelector('[data-level="tutorial-camp-run"]')?.textContent,
  }));
  // Locked level does not start.
  await page.tap('[data-level="oasis-loop"]', { force: true }); // aria-disabled locked card
  await page.waitForTimeout(300);
  const lockedTap = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    zone: window.__DUNE_WANDERER__.getZone(),
  }));

  // Start the tutorial from its card.
  await page.tap('[data-level="tutorial-camp-run"]');
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
  await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'racing', null, { timeout: 5000 });
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    track: window.__DUNE_WANDERER__.getTrack().id,
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
    view: window.__DUNE_WANDERER__.getView(),
    pads: !!document.getElementById('mobile-steer') || !!document.getElementById('mobile-boost'),
    zone: !!document.getElementById('mobile-swipe-zone'),
    leanTrack: !!document.getElementById('mobile-lean-track'),
    leanDot: !!document.getElementById('mobile-lean-dot'),
    swipeHint: !!document.getElementById('mobile-swipe-hint'),
    zoneHeightFrac: (() => { const r = document.getElementById('mobile-swipe-zone').getBoundingClientRect(); return r.height / innerHeight; })(),
    bottomZoneStart: window.__DUNE_MOBILE_CONTROLS__.bottomZoneStart,
    visibleSlider: window.__DUNE_MOBILE_CONTROLS__.visibleSlider,
  }));

  // Auto-sail: no touch at all, the boat sails itself.
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(2));
  const autoSail = await page.evaluate(() => ({
    speed: window.__DUNE_WANDERER__.player.speed,
    heading: window.__DUNE_WANDERER__.player.heading,
  }));

  // Touch starting in the top third does nothing.
  await pointer(page, 'pointerdown', 10, 195, 120);
  await pointer(page, 'pointermove', 10, 320, 120);
  await page.waitForTimeout(250);
  const topTouch = await page.evaluate(() => ({
    swipeActive: window.__DUNE_MOBILE_CONTROLS__.swipeActive,
    lane: window.__DUNE_WANDERER__.player.lane,
    boostHeld: window.__DUNE_MOBILE_CONTROLS__.boostHeld,
  }));
  await pointer(page, 'pointerup', 10, 320, 120);

  // Swipe right: one lane right, no holding needed.
  await page.evaluate(() => { const g = window.__DUNE_WANDERER__; g.player.lane = 0; g.player.lateral = 0; });
  await pointer(page, 'pointerdown', 11, 120, 700);
  await pointer(page, 'pointermove', 11, 230, 700);
  await page.waitForTimeout(150);
  const swipeRight = await page.evaluate(() => ({
    lastSwipe: window.__DUNE_MOBILE_CONTROLS__.lastSwipe,
    laneQueue: window.__DUNE_MOBILE_CONTROLS__.laneQueue,
  }));
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.6));
  const afterRight = await page.evaluate(() => ({
    lane: window.__DUNE_WANDERER__.player.lane,
    lateral: window.__DUNE_WANDERER__.player.lateral,
    speed: window.__DUNE_WANDERER__.player.speed,
  }));
  await page.screenshot({ path: 'screenshots/swipe-lane-right-mobile.png' });
  await pointer(page, 'pointerup', 11, 230, 700);
  await page.waitForTimeout(150);
  const released = await page.evaluate(() => ({
    active: window.__DUNE_MOBILE_CONTROLS__.swipeActive,
    boostHeld: window.__DUNE_MOBILE_CONTROLS__.boostHeld,
  }));

  // Swipe left twice: back through centre to the left lane.
  await pointer(page, 'pointerdown', 12, 270, 700);
  await pointer(page, 'pointermove', 12, 160, 700);
  await page.waitForTimeout(120);
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.4));
  const afterLeft1 = await page.evaluate(() => window.__DUNE_WANDERER__.player.lane);
  await pointer(page, 'pointermove', 12, 60, 700);
  await page.waitForTimeout(120);
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.6));
  const afterLeft = await page.evaluate(() => ({
    lane: window.__DUNE_WANDERER__.player.lane,
    lateral: window.__DUNE_WANDERER__.player.lateral,
  }));
  await pointer(page, 'pointerup', 12, 60, 700);

  // Sensitivity sets swipe distance: a 30 px swipe fires at 180%
  // (threshold ~19 px) but not at 40% (threshold ~85 px).
  async function swipeForSensitivity(pct) {
    await page.evaluate((value) => {
      const g = window.__DUNE_WANDERER__;
      g.setSensitivity(value / 100);
      g.player.lane = 0; g.player.lateral = 0;
      window.__DUNE_MOBILE_CONTROLS__.lastSwipe = null;
    }, pct);
    await pointer(page, 'pointerdown', 13, 150, 700);
    await pointer(page, 'pointermove', 13, 180, 700);
    await page.waitForTimeout(150);
    const out = await page.evaluate(() => ({
      threshold: window.__DUNE_MOBILE_CONTROLS__.thresholdPx(),
      lastSwipe: window.__DUNE_MOBILE_CONTROLS__.lastSwipe,
    }));
    await pointer(page, 'pointerup', 13, 180, 700);
    await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.3));
    out.lane = await page.evaluate(() => window.__DUNE_WANDERER__.player.lane);
    return out;
  }
  const steerLow = await swipeForSensitivity(40);
  const steerHigh = await swipeForSensitivity(180);
  await page.evaluate(() => window.__DUNE_WANDERER__.setSensitivity(0.75));

  // Swipe up jumps.
  await page.evaluate(() => { const g = window.__DUNE_WANDERER__; g.player.airborne = false; g.player.jumpY = 0; });
  await pointer(page, 'pointerdown', 14, 195, 760);
  await pointer(page, 'pointermove', 14, 195, 640);
  await page.waitForTimeout(150);
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.25));
  const jumped = await page.evaluate(() => ({
    airborne: window.__DUNE_WANDERER__.player.airborne,
    jumpY: window.__DUNE_WANDERER__.player.jumpY,
    lastSwipe: window.__DUNE_MOBILE_CONTROLS__.lastSwipe,
  }));
  await pointer(page, 'pointerup', 14, 195, 640);
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(1));

  // Press and hold boosts while held; release stops it.
  await page.evaluate(() => { const g = window.__DUNE_WANDERER__; g.player.boostMeter = 90; g.player.speed = 16; g.player.invulnT = 10; });
  const speedBeforeHold = await page.evaluate(() => window.__DUNE_WANDERER__.player.speed);
  await pointer(page, 'pointerdown', 15, 195, 700);
  await page.waitForTimeout(1000);
  const holding = await page.evaluate(() => ({
    boostHeld: window.__DUNE_MOBILE_CONTROLS__.boostHeld,
  }));
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(1.2));
  const boosted = await page.evaluate(() => ({
    boosting: window.__DUNE_WANDERER__.player.boosting,
    speed: window.__DUNE_WANDERER__.player.speed,
    meter: window.__DUNE_WANDERER__.player.boostMeter,
  }));
  await pointer(page, 'pointerup', 15, 195, 700);
  await page.waitForTimeout(150);
  const boostReleased = await page.evaluate(() => window.__DUNE_MOBILE_CONTROLS__.boostHeld);

  // Third-person race view screenshot on the linear track.
  await page.evaluate(() => {
    const g = window.__DUNE_WANDERER__;
    g.player.s = 90; g.player.lane = 0; g.player.lateral = 0; g.player.speed = 16;
    g.resetView();
    g.simulate(0.6);
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'screenshots/gameplay-mobile-portrait.png' });
  const view = await page.evaluate(() => window.__DUNE_WANDERER__.getView());
  const hud = await hudCheck(page);

  results.portrait = {
    home, homeFit, sensitivityHigh, multi, multiFit, single, singleFit, lockedTap,
    before, autoSail, topTouch, swipeRight, afterRight, released,
    afterLeft1, afterLeft, steerLow, steerHigh, jumped, speedBeforeHold, holding,
    boosted, boostReleased, view, hud, errors,
  };
  await page.close();
}

// Landscape phone: home and zones fit, swipe steering works.
{
  const { page, errors } = await makePage({ width: 844, height: 390 });
  await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: 'screenshots/home-mobile-landscape.png' });
  const homeFit = await fitCheck(page, ['.start-copy', '#open-single', '#open-multi', '.sensitivity-box']);
  await page.tap('#open-single');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/single-player-levels-landscape.png' });
  const singleFit = await fitCheck(page, ['.zone-copy', '#level-list', '[data-level="tutorial-camp-run"]']);
  await page.tap('[data-level="tutorial-camp-run"]');
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
  await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'racing', null, { timeout: 5000 });
  await pointer(page, 'pointerdown', 11, 300, 340);
  await pointer(page, 'pointermove', 11, 430, 340);
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'screenshots/gameplay-mobile-landscape.png' });
  const hud = await hudCheck(page);
  const state = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    swipeActive: window.__DUNE_MOBILE_CONTROLS__.swipeActive,
    lastSwipe: window.__DUNE_MOBILE_CONTROLS__.lastSwipe,
    view: window.__DUNE_WANDERER__.getView(),
  }));
  await pointer(page, 'pointerup', 11, 430, 340);
  results.landscape = { homeFit, singleFit, hud, state, errors };
  await page.close();
}

// Sensitivity and progress persist across a reload.
{
  const { page, errors } = await makePage({ width: 390, height: 844 });
  await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    window.__DUNE_WANDERER__.setSensitivity(1.25);
    window.__DUNE_WANDERER__.setUnlockedLevel(3);
  });
  await page.reload({ waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1500);
  results.persistence = await page.evaluate(() => ({
    sensitivity: window.__DUNE_WANDERER__.getSensitivity(),
    slider: document.getElementById('sensitivity-slider').value,
    unlocked: window.__DUNE_WANDERER__.getUnlockedLevel(),
    progress: document.getElementById('home-progress').textContent,
  }));
  results.persistence.errors = errors;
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
if (!p.home.enabled || !p.home.bodyClass) failures.push('mobile layer did not enable when forced');
if (!p.home.single?.includes('Single Player') || !p.home.multi) failures.push(`minimal home doors missing: ${JSON.stringify(p.home)}`);
if (p.home.levelListVisible || p.home.onlineVisible || p.home.codeVisible) failures.push('home lists levels/lobby up front');
if (p.home.sensitivity !== '75' || p.home.sensitivityLabel !== '75%') failures.push(`sensitivity default not gentle 75%: ${JSON.stringify(p.home)}`);
if (p.home.unlocked !== 0 || p.home.pads) failures.push(`fresh home wrong or pads present: ${JSON.stringify(p.home)}`);
for (const [name, fit] of [['home', p.homeFit], ['multi', p.multiFit], ['single', p.singleFit], ['landscape home', results.landscape.homeFit], ['landscape single', results.landscape.singleFit]]) {
  if (fit.outside.length) failures.push(`${name} does not fit width: ${fit.outside.join(', ')}`);
  if (fit.scrollWidth > fit.viewport.width + 1) failures.push(`${name} sideways scroll: ${fit.scrollWidth} vs ${fit.viewport.width}`);
}
if (!(Math.abs(p.sensitivityHigh.value - 1.4) < 0.001) || p.sensitivityHigh.label !== '140%' || p.sensitivityHigh.saved !== '1.4' || p.sensitivityHigh.pauseSlider !== '140') failures.push(`sensitivity slider did not apply/persist/sync: ${JSON.stringify(p.sensitivityHigh)}`);
if (p.multi.zone !== 'multi' || p.multi.levelOptions !== 11 || !p.multi.online) failures.push(`multiplayer zone incomplete: ${JSON.stringify(p.multi)}`);
if (p.single.zone !== 'single' || p.single.cards !== 11 || p.single.locked !== 10) failures.push(`single player zone wrong: ${JSON.stringify(p.single)}`);
if (p.lockedTap.mode === 'playing') failures.push('locked level started on mobile');
if (p.before.mode !== 'playing' || p.before.track !== 'tutorial-camp-run' || p.before.pads || !p.before.zone) failures.push(`tutorial start wrong: ${JSON.stringify(p.before)}`);
if (p.before.view.mode !== 'third-person' || !p.before.view.sailVisible || !p.before.view.headVisible) failures.push(`not third person: ${JSON.stringify(p.before.view)}`);
if (!(p.autoSail.speed > 8)) failures.push(`auto-run did not run with no touch: ${p.autoSail.speed}`);
if (p.topTouch.swipeActive || p.topTouch.boostHeld) failures.push(`top touch acted: ${JSON.stringify(p.topTouch)}`);
if (p.before.leanTrack || p.before.leanDot || p.before.swipeHint || p.before.visibleSlider) failures.push(`visible gameplay slider still drawn: ${JSON.stringify(p.before)}`);
if (!(Math.abs(p.before.zoneHeightFrac - 2 / 3) < 0.02)) failures.push(`touch zone is not the lower two-thirds: ${JSON.stringify(p.before)}`);
if (p.swipeRight.lastSwipe !== 'right') failures.push(`swipe right did not register: ${JSON.stringify(p.swipeRight)}`);
if (!(p.afterRight.lane === 1 && p.afterRight.lateral > 3)) failures.push(`swipe right did not change lane: ${JSON.stringify(p.afterRight)}`);
if (p.released.active || p.released.boostHeld) failures.push('touch did not reset on release');
if (p.afterLeft1 !== 0 || !(p.afterLeft.lane === -1 && p.afterLeft.lateral < -3)) failures.push(`swipe left did not change lanes: ${JSON.stringify({ afterLeft1: p.afterLeft1, afterLeft: p.afterLeft })}`);
if (!(p.steerLow.threshold > 60 && p.steerLow.lane === 0)) failures.push(`low sensitivity short swipe should not fire: ${JSON.stringify(p.steerLow)}`);
if (!(p.steerHigh.threshold < 30 && p.steerHigh.lane === 1)) failures.push(`high sensitivity short swipe should fire: ${JSON.stringify(p.steerHigh)}`);
if (!p.jumped.airborne || !(p.jumped.jumpY > 0.5) || p.jumped.lastSwipe !== 'up') failures.push(`swipe up jump failed: ${JSON.stringify(p.jumped)}`);
if (!p.holding.boostHeld || !p.boosted.boosting || !(p.boosted.speed > p.speedBeforeHold + 4) || !(p.boosted.meter < 90)) failures.push(`hold boost failed: ${JSON.stringify({ holding: p.holding, boosted: p.boosted, before: p.speedBeforeHold })}`);
if (p.boostReleased) failures.push('boost did not release');
if (!(p.view.distance > 10 && p.view.behind > 0.7 && p.view.sailVisible)) failures.push(`chase camera not behind sail: ${JSON.stringify(p.view)}`);
if (p.hud.centerCoveredBy.length) failures.push(`portrait HUD covers center: ${p.hud.centerCoveredBy.join(', ')}`);
if (p.hud.outside.length) failures.push(`portrait HUD outside viewport: ${p.hud.outside.join(', ')}`);
if (results.landscape.hud.centerCoveredBy.length) failures.push(`landscape HUD covers center: ${results.landscape.hud.centerCoveredBy.join(', ')}`);
if (results.landscape.hud.outside.length) failures.push(`landscape HUD outside viewport: ${results.landscape.hud.outside.join(', ')}`);
if (!results.landscape.state.swipeActive || results.landscape.state.lastSwipe !== 'right') failures.push(`landscape bottom swipe failed: ${JSON.stringify(results.landscape.state)}`);
const per = results.persistence;
if (!(Math.abs(per.sensitivity - 1.25) < 0.001) || per.slider !== '125' || per.unlocked !== 3) failures.push(`sensitivity/progress did not persist: ${JSON.stringify(per)}`);
if (results.killSwitch.enabled || results.killSwitch.rootExists || results.killSwitch.bodyClass) failures.push('kill switch did not disable mobile layer');
const allErrors = [...p.errors, ...results.landscape.errors, ...per.errors, ...results.killSwitch.errors];
if (allErrors.length) failures.push(`browser errors: ${allErrors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
