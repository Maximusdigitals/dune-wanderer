// Temporary removable mobile playtest controls for Dune Wanderer racing.
//
// Removal: delete this file and src/mobile-controls.css, then remove the
// initMobileControls import/hook and the mobileControls reads in src/main.js.
// The desktop keyboard game does not depend on this layer.
//
// Kill switch: ?mobileControls=0 disables it, ?mobileControls=1 forces it.
// By default it auto-enables only on coarse-pointer touch devices.
//
// Swipe layout (no toggle buttons, no pads):
// - The boat auto-sails forward. The player only steers.
// - Touch the BOTTOM part of the screen and swipe/lean left or right:
//   the board tilts and steers that way. A small swipe is a small tilt.
//   Sensitivity is adjustable on the start and pause screens (default
//   75%, gentle) and is applied in src/main.js.
// - Swipe DOWN from the bottom area and hold to brake. Release to sail.
// - Swipe UP sharply from the bottom area for one boost (gust dash).
// - Touches that start above the bottom area do nothing, so they never
//   fight steering. There is no floating joystick and no look layer:
//   the third-person chase camera follows the sail on its own.
import './mobile-controls.css';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
// Bottom swipe zone: touches starting in the lower 45% of the screen steer.
const BOTTOM_ZONE = 0.55;
// Pixels of horizontal swipe for full tilt at 100% sensitivity. Large on
// purpose: sensitivity must not be too much. At the 75% default a full
// tilt takes about 187 px of thumb travel; a 40 px lean is a gentle tilt.
const FULL_TILT_PX = 140;

function mobileControlsEnabled() {
  const param = new URLSearchParams(location.search).get('mobileControls');
  if (['0', 'off', 'false', 'no'].includes(param?.toLowerCase())) return false;
  if (['1', 'on', 'true', 'yes'].includes(param?.toLowerCase())) return true;
  return window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && window.matchMedia?.('(hover: none)').matches);
}

export function initMobileControls(options = {}) {
  const state = {
    enabled: mobileControlsEnabled(),
    // Raw swipe steer before sensitivity: +1 full left, -1 full right.
    // (Same sign as the A/D keys in src/main.js.)
    steer: 0,
    brake: false,
    swipeActive: false,
    swipeDx: 0,
    swipeDy: 0,
    boosts: 0,
    // Kept for older debug readers; there is no joystick any more.
    joystickActive: false,
    moveX: 0,
    moveY: 0,
    moveMagnitude: 0,
  };
  window.__DUNE_MOBILE_CONTROLS__ = state;
  if (!state.enabled) return state;

  document.body.classList.add('mobile-controls-active');

  const root = document.createElement('div');
  root.id = 'mobile-controls';
  root.innerHTML = `
    <div id="mobile-swipe-zone" aria-label="Steering area: swipe left or right along the bottom to tilt and steer, swipe up to boost, swipe down and hold to brake">
      <div id="mobile-lean-track"><div id="mobile-lean-dot"></div></div>
      <div id="mobile-swipe-hint">Swipe bottom to steer · up = boost · down = brake</div>
    </div>
    <button id="mobile-pause" class="mobile-button mobile-pause" type="button" aria-label="Pause">II</button>
  `;
  document.getElementById('game-shell').appendChild(root);

  const zone = root.querySelector('#mobile-swipe-zone');
  const leanDot = root.querySelector('#mobile-lean-dot');
  const pauseButton = root.querySelector('#mobile-pause');

  // Touch wording lives here so removing this layer restores desktop copy.
  const startNote = document.querySelector('.start-note');
  if (startNote) startNote.textContent = 'The boat sails itself. Swipe along the bottom of the screen to tilt and steer, swipe up to boost, swipe down and hold to brake. Set steering sensitivity above if it feels too sharp or too gentle.';
  const controlsGrid = document.querySelector('.controls-grid');
  if (controlsGrid) {
    controlsGrid.innerHTML = `
      <span><b>Bottom swipe</b> Tilt and steer left / right</span><span><b>Auto-sail</b> Boat sails itself</span>
      <span><b>Swipe up</b> Boost (gust dash)</span><span><b>Swipe down + hold</b> Brake</span>
      <span><b>Sensitivity slider</b> Gentle to sharp</span><span><b>II</b> Pause</span>`;
  }
  const hint = document.getElementById('controls-hint');
  if (hint) hint.innerHTML = '<b>Bottom swipe</b> steer &nbsp; <b>Up</b> boost &nbsp; <b>Down</b> brake';
  const miniControls = document.querySelector('.mini-controls');
  if (miniControls) miniControls.textContent = 'Bottom swipe steers · swipe up boosts · swipe down and hold brakes · sensitivity slider above';

  let swipePointerId = null;
  let startX = 0;
  let startY = 0;
  let boostFiredThisTouch = false;

  const isPlaying = () => options.getMode?.() === 'playing';

  function renderLean() {
    // Dot travels opposite the steer sign: swipe right, dot right.
    const pct = 50 - state.steer * 44;
    leanDot.style.left = `${pct}%`;
    zone.classList.toggle('braking', state.brake);
    zone.classList.toggle('active', state.swipeActive);
  }
  function resetSwipe() {
    swipePointerId = null;
    state.swipeActive = false;
    state.steer = 0;
    state.brake = false;
    state.swipeDx = 0;
    state.swipeDy = 0;
    renderLean();
  }
  function updateSwipe(clientX, clientY) {
    const dx = clientX - startX;
    const dy = clientY - startY;
    state.swipeDx = dx;
    state.swipeDy = dy;
    // Small dead zone so a resting thumb does not wander the boat.
    const effective = Math.abs(dx) < 6 ? 0 : dx - Math.sign(dx) * 6;
    state.steer = clamp(-effective / FULL_TILT_PX, -1, 1);
    // Brake: swipe down and hold. Steering still works while braking.
    state.brake = dy > 42;
    // Boost: one sharp swipe up per touch, mostly vertical so a hard
    // steering swipe does not fire it by accident.
    if (!boostFiredThisTouch && dy < -78 && Math.abs(dy) > Math.abs(dx) * 1.15) {
      boostFiredThisTouch = true;
      if (isPlaying()) {
        options.onBoost?.();
        state.boosts++;
      }
    }
    renderLean();
  }

  // Only touches that START in the bottom zone steer. A touch starting
  // higher up never reaches this handler and does nothing.
  zone.addEventListener('pointerdown', (event) => {
    if (!isPlaying() || swipePointerId !== null) return;
    if (event.clientY < window.innerHeight * BOTTOM_ZONE) return;
    event.preventDefault();
    swipePointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    boostFiredThisTouch = false;
    state.swipeActive = true;
    try { zone.setPointerCapture(event.pointerId); } catch { /* synthetic test events may not capture */ }
    updateSwipe(event.clientX, event.clientY);
  }, { passive: false });
  // Moves and releases are routed on the root by pointer id, so a thumb
  // gliding up out of the zone keeps steering instead of dropping, and
  // synthetic headless events that cannot capture still route.
  root.addEventListener('pointermove', (event) => {
    if (event.pointerId !== swipePointerId) return;
    event.preventDefault();
    updateSwipe(event.clientX, event.clientY);
  }, { passive: false });
  root.addEventListener('pointerup', (event) => {
    if (event.pointerId === swipePointerId) resetSwipe();
  }, { passive: false });
  root.addEventListener('pointercancel', (event) => {
    if (event.pointerId === swipePointerId) resetSwipe();
  }, { passive: false });

  pauseButton.addEventListener('pointerdown', (event) => event.stopPropagation());
  pauseButton.addEventListener('click', () => options.onPause?.());

  document.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (event) => {
    if (isPlaying()) event.preventDefault();
  }, { passive: false });

  function syncUi() {
    const playing = isPlaying();
    root.classList.toggle('playing', playing);
    if (!playing && swipePointerId !== null) resetSwipe();
    zone.classList.toggle('boost-cooling', playing && options.getDashReady?.() === false);
    requestAnimationFrame(syncUi);
  }
  renderLean();
  requestAnimationFrame(syncUi);

  return state;
}
