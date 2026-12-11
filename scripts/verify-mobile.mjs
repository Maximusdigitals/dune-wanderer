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
    const ids = ['player-card', 'quest-card', 'speed-card', 'minimap', 'mobile-pause', 'mobile-quest-log', 'mobile-dash', 'mobile-fire-pot', 'mobile-fire', 'mobile-steer'];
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

// Portrait phone: fixed SAIL pad, fixed FIRE button, look-only screen,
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
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    pos: window.__DUNE_WANDERER__.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
    stones: window.__DUNE_WANDERER__.player.stones,
    sailVisible: window.__DUNE_WANDERER__.player.sail.visible,
    steerRect: document.getElementById('mobile-steer').getBoundingClientRect().toJSON(),
    fireRect: document.getElementById('mobile-fire').getBoundingClientRect().toJSON(),
  }));
  const steerCenter = { x: before.steerRect.left + before.steerRect.width / 2, y: before.steerRect.top + before.steerRect.height / 2 };
  const fireCenter = { x: before.fireRect.left + before.fireRect.width / 2, y: before.fireRect.top + before.fireRect.height / 2 };

  // 1. Look-only drag in the middle of the screen: turns the head, does
  // not move the boat, does not fire.
  await pointer(page, 'pointerdown', 10, 195, 400);
  await pointer(page, 'pointermove', 10, 150, 300);
  await page.waitForTimeout(350);
  const lookOnly = await page.evaluate(() => ({
    lookYawOffset: window.__DUNE_MOBILE_CONTROLS__.lookYawOffset,
    lookPitchOffset: window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset,
    cameraPitch: window.__DUNE_WANDERER__.getCameraPitch(),
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    moveMagnitude: window.__DUNE_MOBILE_CONTROLS__.moveMagnitude,
    firing: window.__DUNE_MOBILE_CONTROLS__.firing,
    speed: window.__DUNE_WANDERER__.player.speed,
    stones: window.__DUNE_WANDERER__.player.stones,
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
    speed: window.__DUNE_WANDERER__.player.speed,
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
  await page.waitForFunction((start) => {
    const p = window.__DUNE_WANDERER__.player;
    return p.speed > 4 && Math.hypot(p.pos.x - start[0], p.pos.z - start[2]) > 2.5;
  }, before.pos, { timeout: 45000 });
  const sailing = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
  }));

  // 4. Fixed FIRE button fires immediately on hold, while steering is held.
  await pointer(page, 'pointerdown', 22, fireCenter.x, fireCenter.y);
  await page.waitForTimeout(250);
  const firing = await page.evaluate(() => ({
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    aiming: window.__DUNE_MOBILE_CONTROLS__.aiming,
    firing: window.__DUNE_MOBILE_CONTROLS__.firing,
    stones: window.__DUNE_WANDERER__.player.stones,
  }));
  // Hold repeats only when reload is ready.
  await page.evaluate(() => { window.__DUNE_WANDERER__.player.reload = 0; });
  await page.waitForFunction((stones) => window.__DUNE_WANDERER__.player.stones < stones, firing.stones, { timeout: 10000 });
  const afterHold = await page.evaluate(() => ({ stones: window.__DUNE_WANDERER__.player.stones }));

  // 5. Glide the same FIRE finger across the screen: it keeps firing
  // AND aims (look offsets move). Release adds no extra shot.
  const lookBeforeGlide = await page.evaluate(() => ({
    yaw: window.__DUNE_MOBILE_CONTROLS__.lookYawOffset,
    pitch: window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset,
    stones: window.__DUNE_WANDERER__.player.stones,
  }));
  await pointer(page, 'pointermove', 22, fireCenter.x - 90, fireCenter.y - 120);
  await pointer(page, 'pointermove', 22, fireCenter.x - 140, fireCenter.y - 170);
  await page.waitForTimeout(250);
  await page.evaluate(() => { window.__DUNE_WANDERER__.player.reload = 0; });
  await page.waitForFunction((stones) => window.__DUNE_WANDERER__.player.stones < stones, lookBeforeGlide.stones, { timeout: 10000 });
  const glide = await page.evaluate(() => ({
    yaw: window.__DUNE_MOBILE_CONTROLS__.lookYawOffset,
    pitch: window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset,
    firing: window.__DUNE_MOBILE_CONTROLS__.firing,
    stones: window.__DUNE_WANDERER__.player.stones,
  }));
  await pointer(page, 'pointerup', 22, fireCenter.x - 140, fireCenter.y - 170);
  await page.evaluate(() => { window.__DUNE_WANDERER__.player.reload = 0; });
  await page.waitForTimeout(350);
  const afterFire = await page.evaluate(() => ({
    stones: window.__DUNE_WANDERER__.player.stones,
    firing: window.__DUNE_MOBILE_CONTROLS__.firing,
  }));

  // Release the SAIL pad before the look-only checks, so they measure
  // the look drag alone, not the still-held steering touch.
  await pointer(page, 'pointerup', 11, steerCenter.x + 34, steerCenter.y - 54);
  await page.waitForTimeout(200);
  const steerGone = await page.evaluate(() => ({
    active: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    magnitude: window.__DUNE_MOBILE_CONTROLS__.moveMagnitude,
  }));

  // 6. Look straight up: pitch range must reach a buzzard overhead.
  await pointer(page, 'pointerdown', 23, 195, 400);
  await pointer(page, 'pointermove', 23, 195, 220);
  await page.waitForTimeout(350);
  const lookUp = await page.evaluate(() => ({
    lookPitchOffset: window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset,
    cameraPitch: window.__DUNE_WANDERER__.getCameraPitch(),
    joystickActive: window.__DUNE_MOBILE_CONTROLS__.joystickActive,
    firing: window.__DUNE_MOBILE_CONTROLS__.firing,
  }));
  await pointer(page, 'pointerup', 23, 195, 220);
  // Reset the look back to level for the rest of the checks.
  await page.evaluate(() => {
    window.__DUNE_MOBILE_CONTROLS__.lookYawOffset = 0;
    window.__DUNE_MOBILE_CONTROLS__.lookPitchOffset = 0;
  });

  // 7. Aim up at a buzzard overhead and fire: the shot must fly upward.
  const buzzardShot = await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    const buzzard = game.buzzards[0];
    const fwd = { x: Math.sin(game.player.heading), z: Math.cos(game.player.heading) };
    buzzard.pos.set(game.player.pos.x + fwd.x * 15, game.player.pos.y + 15, game.player.pos.z + fwd.z * 15);
    buzzard.state = 'circle';
    buzzard.center.copy(game.player.pos);
    buzzard.hp = buzzard.maxHp;
    // Point the crosshair at it: ~40 degrees up.
    game.mobileControls.lookYawOffset = 0;
    game.mobileControls.lookPitchOffset = 0.72;
    game.simulate(0.3);
    game.player.stones = 20;
    game.player.reload = 0;
    const fired = game.fireCatapult(false);
    const projectile = game.projectiles.filter((p) => !p.hostile).at(-1);
    const velY = projectile ? projectile.vel.y : null;
    game.simulate(0.25);
    return { fired, velY, pitch: game.getCameraPitch(), hp: buzzard.hp, maxHp: buzzard.maxHp };
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'screenshots/fp-look-up-buzzard-mobile.png' });

  // Stage a cave + buzzard screenshot in the expanded world.
  await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    const cave = game.caves[0];
    game.player.pos.set(cave.x + 18, 6, cave.z + 18);
    game.player.heading = Math.atan2(cave.x - game.player.pos.x, cave.z - game.player.pos.z);
    game.player.speed = 0;
    game.mobileControls.lookYawOffset = 0;
    game.mobileControls.lookPitchOffset = 0;
    const buzzard = game.buzzards[0];
    buzzard.pos.set(cave.x + 10, game.player.pos.y + 7, cave.z + 10);
    buzzard.state = 'circle';
    buzzard.center.copy(game.player.pos);
    game.simulate(0.4);
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/gameplay-mobile-portrait.png' });
  await page.screenshot({ path: 'screenshots/sand-cave-mobile.png' });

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

  results.portrait = { startFit, before, lookOnly, nearPad, steerVisible, sailing, firing, afterHold, lookBeforeGlide, glide, afterFire, lookUp, buzzardShot, steerGone, hud, questLog, fetchLabel, fetched, delivered, trapClosing, sandworm, errors };
  await page.close();
}

// Landscape phone gameplay fit.
{
  const { page, errors } = await makePage({ width: 844, height: 390 });
  await page.goto(`${baseUrl}?mobileControls=1&autostart=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1800);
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
    speed: window.__DUNE_WANDERER__.player.speed,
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
if (!p.before.fireRect || p.before.fireRect.width < 80) failures.push('fixed FIRE button missing or too small');
// Look-only drag: head turns, boat does not move, no fire.
if (!(p.lookOnly.lookYawOffset > 0.15)) failures.push(`look drag did not turn head: yaw offset ${p.lookOnly.lookYawOffset}`);
if (!(p.lookOnly.lookPitchOffset > 0.3)) failures.push(`look drag up did not raise pitch: ${p.lookOnly.lookPitchOffset}`);
if (!(p.lookOnly.cameraPitch > 0.3)) failures.push(`look drag up did not raise camera pitch: ${p.lookOnly.cameraPitch}`);
if (p.lookOnly.joystickActive || p.lookOnly.moveMagnitude !== 0) failures.push('look drag moved the boat');
if (p.lookOnly.firing || p.lookOnly.stones !== p.before.stones) failures.push('look drag fired');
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
// Fixed FIRE button: immediate fire on hold, repeat, glide-to-aim keeps firing.
if (!p.firing.joystickActive || !p.firing.aiming || !p.firing.firing) failures.push('simultaneous SAIL pad + FIRE hold failed');
if (!(p.firing.stones === p.before.stones - 1)) failures.push('FIRE hold did not fire immediately on touch down');
if (!(p.afterHold.stones === p.firing.stones - 1)) failures.push('holding FIRE did not repeat fire after reload');
if (!(p.glide.yaw > p.lookBeforeGlide.yaw + 0.15)) failures.push(`FIRE glide did not aim: yaw ${p.lookBeforeGlide.yaw} -> ${p.glide.yaw}`);
if (!(p.glide.pitch > p.lookBeforeGlide.pitch + 0.3)) failures.push(`FIRE glide up did not raise pitch: ${p.lookBeforeGlide.pitch} -> ${p.glide.pitch}`);
if (!p.glide.firing) failures.push('FIRE glide stopped firing while aiming');
if (!(p.glide.stones < p.lookBeforeGlide.stones)) failures.push('FIRE glide did not keep firing while aiming');
if (!(p.afterFire.stones === p.glide.stones)) failures.push('FIRE release added an extra shot');
if (p.afterFire.firing) failures.push('FIRE stayed active after release');
// Look up range: buzzard overhead.
if (!(p.lookUp.lookPitchOffset > 0.6)) failures.push(`look up range too small: pitch offset ${p.lookUp.lookPitchOffset}`);
if (!(p.lookUp.cameraPitch > 0.6)) failures.push(`look up did not raise camera pitch enough: ${p.lookUp.cameraPitch}`);
if (p.lookUp.joystickActive || p.lookUp.firing) failures.push('look up drag moved the boat or fired');
if (!p.buzzardShot.fired || !(p.buzzardShot.velY > 20)) failures.push(`upward shot did not fly up at the buzzard: ${JSON.stringify(p.buzzardShot)}`);
if (!(p.buzzardShot.pitch > 0.6)) failures.push(`buzzard aim pitch too low: ${p.buzzardShot.pitch}`);
if (p.steerGone.active || p.steerGone.magnitude !== 0) failures.push('SAIL pad did not reset on release');
if (p.hud.centerCoveredBy.length) failures.push(`portrait HUD covers center: ${p.hud.centerCoveredBy.join(', ')}`);
if (p.hud.outside.length) failures.push(`portrait HUD outside viewport: ${p.hud.outside.join(', ')}`);
if (!p.questLog.open || !p.questLog.visible || !p.questLog.text.includes('Quest Log')) failures.push('mobile quest log button failed');
if (p.fetched.water !== 100 || p.fetched.quest !== 1) failures.push('mobile fetch interaction failed');
if (p.delivered.water !== 0 || p.delivered.quest !== 2) failures.push('mobile deliver interaction failed');
if (p.trapClosing.state !== 'closing' || !p.trapClosing.trapVisible || !p.trapClosing.card) failures.push('trap oasis did not close on fetch attempt');
if (p.sandworm.state !== 'chase' || !p.sandworm.visible || p.sandworm.name !== 'Giant Sandworm') failures.push('giant sandworm did not erupt and chase');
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
