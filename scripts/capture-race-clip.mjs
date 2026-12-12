// Race proof clip: start screen -> countdown -> GO -> gate pass ->
// overtake -> finish screen. Frames are real renders; game time is
// advanced with the debug simulate() between frames (headless rendering
// is too slow for real-time capture), and the overtake/finish are staged
// by placing the boat on the racing line. Stitched with ffmpeg at 8fps.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const url = process.argv[2] || 'http://127.0.0.1:4173/';
const frameDir = '/tmp/race-frames';
const out = process.argv[3] || 'screenshots/race-clip.mp4';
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
await page.waitForTimeout(2000);

let frame = 0;
async function snap() {
  await page.screenshot({ path: `${frameDir}/f${String(frame++).padStart(3, '0')}.png` });
}
async function steps(n, seconds) {
  for (let i = 0; i < n; i++) {
    await page.evaluate((s) => window.__DUNE_WANDERER__.simulate(s), seconds);
    await snap();
  }
}

// 1. Start screen.
await snap();
await snap();

// 2. Countdown 3-2-1-GO.
await page.click('#start-button');
await page.waitForTimeout(400);
await snap();
await steps(3, 1.05);
await page.keyboard.down('KeyW');
await steps(2, 0.6);

// 3. Sail to the next gate and through it (Bone Field).
await steps(8, 0.5);
const gateAfter = await page.evaluate(() => window.__DUNE_WANDERER__?.race.gateIndex);

// 4. Overtake: place the boat behind the last-place rival on their line
//    to their next gate, same lap/gate so the standings position is real,
//    then boost past. Passing them must improve the position number.
const staged = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const target = [...g.racers].sort((a, b) => g.racerProgress(a) - g.racerProgress(b))[0];
  const gate = g.gates[target.gateIndex];
  const dx = gate.x - target.pos.x;
  const dz = gate.z - target.pos.z;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  g.race.lap = target.lap;
  g.race.gateIndex = target.gateIndex;
  // 16 m behind, 4 m to the side so the rival is in frame ahead.
  g.player.pos.x = target.pos.x - ux * 16 - uz * 4;
  g.player.pos.z = target.pos.z - uz * 16 + ux * 4;
  g.player.heading = Math.atan2(ux, uz);
  g.player.speed = 24;
  g.player.dashCd = 0;
  return { target: target.name, slot: target.slot, gate: gate.name, position: g.race.position };
});
await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.1));
await snap();
// Steer for the next gate each step on the offset line, as a player
// would: a fixed heading veers off after hazard deflections, and aiming
// straight at the rival just tailgates into the push-apart zone.
async function chaseSteps(n, seconds) {
  for (let i = 0; i < n; i++) {
    await page.evaluate(() => {
      const g = window.__DUNE_WANDERER__;
      const gate = g.gates[g.race.gateIndex];
      g.player.heading = Math.atan2(gate.x - g.player.pos.x, gate.z - g.player.pos.z);
    });
    await page.evaluate((s) => window.__DUNE_WANDERER__.simulate(s), seconds);
    await snap();
  }
}
await chaseSteps(2, 0.4);
await page.evaluate(() => window.__DUNE_WANDERER__.gustDash());
await chaseSteps(10, 0.4);
const positionAfterOvertake = await page.evaluate(() => window.__DUNE_WANDERER__?.race.position);

// 5. Finish: lap 3, next gate is Start/Finish, sail the last straight.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.race.lap = 3;
  g.race.gateIndex = 0;
  g.race.lapTimes = [58.4, 55.1];
  g.race.bestLap = 55.1;
  const gate = g.gates[0];
  const prev = g.gates[g.gates.length - 1];
  const dx = gate.x - prev.x;
  const dz = gate.z - prev.z;
  const len = Math.hypot(dx, dz) || 1;
  g.player.pos.x = gate.x - (dx / len) * 55;
  g.player.pos.z = gate.z - (dz / len) * 55;
  g.player.heading = Math.atan2(dx / len, dz / len);
  g.player.speed = 24;
});
await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.1));
await snap();
await steps(6, 0.45);
const finished = await page.evaluate(() => window.__DUNE_WANDERER__?.race.finished);
// Hold the finish screen.
await snap();
await snap();
await snap();
await snap();
await page.keyboard.up('KeyW');

console.log(JSON.stringify({ frames: frame, gateAfter, staged, positionAfterOvertake, finished, errors }, null, 1));
await browser.close();
execSync(`ffmpeg -y -framerate 8 -i ${frameDir}/f%03d.png -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${out}`, { stdio: 'inherit' });
console.log(`wrote ${out}`);
