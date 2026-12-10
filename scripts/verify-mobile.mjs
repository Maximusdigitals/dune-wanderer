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
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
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
    const ids = ['player-card', 'quest-card', 'speed-card', 'minimap', 'mobile-pause', 'mobile-quest-log', 'mobile-dash', 'mobile-fire-pot'];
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

// Portrait phone: start fit, joystick movement/steering, simultaneous aim, fire, cancel, interact.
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
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    pos: window.__DUNE_WANDERER__.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
    stones: window.__DUNE_WANDERER__.player.stones,
  }));

  // Left pad appears where touched, drag up-right to sail and steer.
  await pointer(page, 'pointerdown', 11, 92, 650);
  await pointer(page, 'pointermove', 11, 126, 596);
  await page.waitForTimeout(250);
  const joystickVisible = await page.evaluate(() => {
    const el = document.getElementById('mobile-joystick');
    const r = el.getBoundingClientRect();
    return { visible: !el.classList.contains('hidden'), centerX: r.left + r.width / 2, centerY: r.top + r.height / 2, state: { ...window.__DUNE_MOBILE_CONTROLS__ } };
  });
  await page.waitForFunction((start) => {
    const p = window.__DUNE_WANDERER__.player;
    return p.speed > 4 && Math.hypot(p.pos.x - start[0], p.pos.z - start[2]) > 2.5;
  }, before.pos, { timeout: 45000 });
  const sailing = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
  }));

  // Right tap fires immediately on touch down. No drag, no release shot.
  await pointer(page, 'pointerdown', 22, 292, 470);
  await page.waitForTimeout(250);
  const aiming = await page.evaluate(() => ({
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    aiming: window.__DUNE_MOBILE_CONTROLS__.aiming,
    firing: window.__DUNE_MOBILE_CONTROLS__.firing,
    stones: window.__DUNE_WANDERER__.player.stones,
    aim: window.__DUNE_WANDERER__.getAim(),
    aimVisible: !document.getElementById('mobile-aim').classList.contains('hidden'),
  }));
  // Hold repeats only when reload is ready.
  await page.evaluate(() => { window.__DUNE_WANDERER__.player.reload = 0; });
  await page.waitForFunction((stones) => window.__DUNE_WANDERER__.player.stones < stones, aiming.stones, { timeout: 10000 });
  const afterHold = await page.evaluate(() => ({ stones: window.__DUNE_WANDERER__.player.stones }));
  await pointer(page, 'pointerup', 22, 292, 470);
  await page.evaluate(() => { window.__DUNE_WANDERER__.player.reload = 0; });
  await page.waitForTimeout(350);
  const afterFire = await page.evaluate(() => ({
    stones: window.__DUNE_WANDERER__.player.stones,
    aiming: window.__DUNE_MOBILE_CONTROLS__.aiming,
  }));

  // Horizontal right swipe looks instead of pull-aiming; release adds no shot.
  const yawBefore = await page.evaluate(() => window.__DUNE_WANDERER__.getCameraYaw());
  await pointer(page, 'pointerdown', 23, 250, 470);
  await page.waitForTimeout(150);
  const swipeTapStones = await page.evaluate(() => window.__DUNE_WANDERER__.player.stones);
  await pointer(page, 'pointermove', 23, 292, 474);
  await pointer(page, 'pointermove', 23, 342, 478);
  await page.waitForTimeout(250);
  const swipe = await page.evaluate(() => {
    window.__DUNE_WANDERER__.simulate(0.5);
    return {
      lookYawOffset: window.__DUNE_MOBILE_CONTROLS__.lookYawOffset,
      lookSwipeActive: window.__DUNE_MOBILE_CONTROLS__.lookSwipeActive,
      firing: window.__DUNE_MOBILE_CONTROLS__.firing,
      cameraYaw: window.__DUNE_WANDERER__.getCameraYaw(),
      stones: window.__DUNE_WANDERER__.player.stones,
    };
  });
  await page.evaluate(() => { window.__DUNE_WANDERER__.player.reload = 0; });
  await pointer(page, 'pointerup', 23, 342, 478);
  await page.waitForTimeout(300);
  const afterCancel = await page.evaluate(() => ({ stones: window.__DUNE_WANDERER__.player.stones }));

  // Stage a cave + buzzard screenshot in the expanded world.
  await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    const cave = game.caves[0];
    game.player.pos.set(cave.x + 18, 6, cave.z + 18);
    game.player.heading = Math.atan2(cave.x - game.player.pos.x, cave.z - game.player.pos.z);
    game.player.speed = 0;
    game.mobileControls.lookYawOffset = 0;
    const buzzard = game.buzzards[0];
    buzzard.pos.set(cave.x + 10, game.player.pos.y + 7, cave.z + 10);
    buzzard.state = 'circle';
    buzzard.center.copy(game.player.pos);
    game.simulate(0.4);
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/gameplay-mobile-portrait.png' });
  await page.screenshot({ path: 'screenshots/sand-cave-mobile.png' });

  await pointer(page, 'pointerup', 11, 126, 596);
  await page.waitForTimeout(200);
  const joystickGone = await page.evaluate(() => ({
    hidden: document.getElementById('mobile-joystick').classList.contains('hidden'),
    active: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    magnitude: window.__DUNE_MOBILE_CONTROLS__.moveMagnitude,
  }));

  const hud = await hudCheck(page);
  await page.tap('#mobile-quest-log');
  await page.waitForTimeout(300);
  const questLog = await page.evaluate(() => ({
    open: window.__DUNE_WANDERER__.state.questLogOpen,
    visible: !document.getElementById('quest-log').classList.contains('hidden'),
    text: document.getElementById('quest-log').textContent,
  }));
  await page.screenshot({ path: 'screenshots/rpg-quest-log-mobile.png' });
  await page.tap('#mobile-quest-log');

  // Contextual interact button: fetch, then deliver.
  await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    game.player.pos.set(-49, 3, -18);
    game.player.speed = 0;
  });
  await page.waitForFunction(() => !document.getElementById('mobile-interact').classList.contains('hidden'), null, { timeout: 10000 });
  const fetchLabel = await page.textContent('#mobile-interact');
  await page.tap('#mobile-interact');
  await page.waitForTimeout(350);
  const fetched = await page.evaluate(() => ({ water: window.__DUNE_WANDERER__.player.water, quest: window.__DUNE_WANDERER__.state.questStage }));
  await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    game.player.pos.set(0, 4, 64);
    game.player.speed = 0;
  });
  await page.waitForFunction(() => document.getElementById('mobile-interact').textContent.includes('Deliver'), null, { timeout: 10000 });
  await page.tap('#mobile-interact');
  await page.waitForTimeout(350);
  const delivered = await page.evaluate(() => ({ water: window.__DUNE_WANDERER__.player.water, quest: window.__DUNE_WANDERER__.state.questStage, xp: window.__DUNE_WANDERER__.player.xp }));

  // Trap oasis: fetch attempt closes pool, then giant sandworm erupts for screenshot.
  await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    game.player.pos.set(game.places.mirageOasis.x + 8, 4, game.places.mirageOasis.z);
    game.player.speed = 0;
    game.player.hp = game.player.maxHp;
  });
  await page.waitForFunction(() => !document.getElementById('mobile-interact').classList.contains('hidden'), null, { timeout: 10000 });
  await page.tap('#mobile-interact');
  const trapClosing = await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    game.simulate(0.45);
    // Frame the closing pool: back off east of it and face west at the trap.
    game.player.pos.set(game.places.mirageOasis.x + 17, 4, game.places.mirageOasis.z + 4);
    game.player.heading = -Math.PI / 2 + 0.24;
    game.player.speed = 0;
    game.mobileControls.lookYawOffset = 0;
    game.simulate(0.12);
    return { state: game.mimic.state, trapVisible: game.mimic.trapGroup.visible, card: !document.getElementById('mimic-card').classList.contains('hidden') };
  });
  await page.waitForTimeout(120);
  await page.screenshot({ path: 'screenshots/trap-oasis-closing-mobile.png' });
  const sandworm = await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    game.simulate(2.1);
    // Far enough south that the whole towering worm fits the portrait frame.
    game.player.pos.set(game.places.mirageOasis.x + 7, 4, game.places.mirageOasis.z + 46);
    game.player.heading = Math.PI - 0.15;
    game.player.speed = 0;
    game.mobileControls.lookYawOffset = 0;
    game.simulate(0.12);
    return { state: game.mimic.state, name: game.mimic.name, visible: game.mimic.group.visible, height: 20.5 };
  });
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'screenshots/sandworm-mobile.png' });

  results.portrait = { startFit, before, joystickVisible, sailing, aiming, afterHold, afterFire, yawBefore, swipeTapStones, swipe, afterCancel, joystickGone, hud, questLog, fetchLabel, fetched, delivered, trapClosing, sandworm, errors };
  await page.close();
}

// Landscape phone gameplay fit.
{
  const { page, errors } = await makePage({ width: 844, height: 390 });
  await page.goto(`${baseUrl}?mobileControls=1&autostart=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1800);
  await pointer(page, 'pointerdown', 11, 150, 292);
  await pointer(page, 'pointermove', 11, 150, 238);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'screenshots/gameplay-mobile-landscape.png' });
  const hud = await hudCheck(page);
  const state = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    speed: window.__DUNE_WANDERER__.player.speed,
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
  }));
  await pointer(page, 'pointerup', 11, 150, 238);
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
if (!p.joystickVisible.visible || Math.abs(p.joystickVisible.centerX - 92) > 2 || Math.abs(p.joystickVisible.centerY - 650) > 2) failures.push('joystick did not appear at thumb position');
if (!(p.sailing.speed > 4)) failures.push(`joystick did not build sail speed: ${p.sailing.speed}`);
const moved = Math.hypot(p.sailing.pos[0] - p.before.pos[0], p.sailing.pos[2] - p.before.pos[2]);
if (!(moved > 2.5)) failures.push(`joystick did not move boat enough: ${moved}`);
if (!(p.sailing.heading < p.before.heading - 0.08)) failures.push(`joystick up-right did not steer right: ${p.before.heading} -> ${p.sailing.heading}`);
if (!p.aiming.joystickActive || !p.aiming.aiming || !p.aiming.firing || !p.aiming.aimVisible) failures.push('simultaneous joystick + tap fire failed');
if (!(p.aiming.stones === p.before.stones - 1)) failures.push('right tap did not fire immediately on touch down');
if (p.aiming.aim.guideVisible || !p.aiming.aim.markerVisible) failures.push('mobile aim curve should be hidden and marker visible');
if (!(p.afterHold.stones === p.aiming.stones - 1)) failures.push('holding right side did not repeat fire after reload');
if (!(p.afterFire.stones === p.afterHold.stones)) failures.push('release added an extra shot');
if (!p.swipe.lookSwipeActive || p.swipe.firing) failures.push('right swipe did not switch to look mode');
if (!(p.swipe.lookYawOffset < -0.15)) failures.push(`swipe right did not create look offset: ${p.swipe.lookYawOffset}`);
if (!(Math.abs(p.swipe.cameraYaw - p.yawBefore) > 0.08)) failures.push(`swipe did not change camera yaw: ${p.yawBefore} -> ${p.swipe.cameraYaw}`);
if (!(p.afterCancel.stones === p.swipeTapStones)) failures.push('swipe release added a shot');
if (!p.joystickGone.hidden || p.joystickGone.active || p.joystickGone.magnitude !== 0) failures.push('joystick did not disappear/reset on release');
if (p.hud.centerCoveredBy.length) failures.push(`portrait HUD covers center: ${p.hud.centerCoveredBy.join(', ')}`);
if (p.hud.outside.length) failures.push(`portrait HUD outside viewport: ${p.hud.outside.join(', ')}`);
if (!p.questLog.open || !p.questLog.visible || !p.questLog.text.includes('Quest Log')) failures.push('mobile quest log button failed');
if (p.fetched.water !== 100 || p.fetched.quest !== 1) failures.push('mobile fetch interaction failed');
if (p.delivered.water !== 0 || p.delivered.quest !== 2) failures.push('mobile deliver interaction failed');
if (p.trapClosing.state !== 'closing' || !p.trapClosing.trapVisible || !p.trapClosing.card) failures.push('trap oasis did not close on fetch attempt');
if (p.sandworm.state !== 'chase' || !p.sandworm.visible || p.sandworm.name !== 'Giant Sandworm') failures.push('giant sandworm did not erupt and chase');
if (results.landscape.hud.centerCoveredBy.length) failures.push(`landscape HUD covers center: ${results.landscape.hud.centerCoveredBy.join(', ')}`);
if (results.landscape.hud.outside.length) failures.push(`landscape HUD outside viewport: ${results.landscape.hud.outside.join(', ')}`);
if (!results.landscape.state.joystickActive) failures.push('landscape joystick did not activate');
if (results.killSwitch.enabled || results.killSwitch.rootExists || results.killSwitch.bodyClass) failures.push('kill switch did not disable mobile layer');
const allErrors = [...p.errors, ...results.landscape.errors, ...results.killSwitch.errors];
if (allErrors.length) failures.push(`browser errors: ${allErrors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
