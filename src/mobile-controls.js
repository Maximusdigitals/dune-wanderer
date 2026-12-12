// Temporary removable mobile playtest layer. Delete with mobile-controls.css
// and the initMobileControls hook in main.js to return to desktop-only.
//
// Linear runner touch controls, no pads and nothing drawn for steering:
//   swipe left / right  -> change one lane (quick flick, no holding)
//   swipe up            -> jump
//   swipe down          -> slam down fast (land on enemies)
//   press and hold      -> boost while held (after a short still press,
//                          or keep holding after a swipe)
// Touches start in the lower two-thirds of the screen. The menu/pause
// sensitivity slider sets how short a swipe can be.
import './mobile-controls.css';

const TOUCH_ZONE_TOP = 1 / 3; // lower two-thirds of the screen
const HOLD_MS = 220;

export function initMobileControls({ onPause, getMode, getSensitivity }) {
  const params = new URLSearchParams(window.location.search);
  const forced = params.get('mobileControls');
  const coarse = window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
  const enabled = forced === '1' || (forced !== '0' && coarse);
  const state = {
    enabled,
    laneQueue: 0,
    jumpQueued: false,
    slamQueued: false,
    boostHeld: false,
    visibleSlider: false,
    joystickActive: false,
    swipeActive: false,
    lastSwipe: null,
    bottomZoneStart: TOUCH_ZONE_TOP,
    thresholdPx: () => Math.round(Math.min(90, Math.max(16, 34 / (getSensitivity?.() || 0.75)))),
  };
  window.__DUNE_MOBILE_CONTROLS__ = state;
  if (!enabled) return state;

  document.body.classList.add('mobile-controls-active');
  const root = document.createElement('div');
  root.id = 'mobile-controls';
  root.innerHTML = `
    <div id="mobile-swipe-zone" aria-hidden="true"></div>
    <button id="mobile-pause" class="mobile-button mobile-pause" type="button" aria-label="Pause">II</button>
  `;
  document.body.appendChild(root);
  const zone = root.querySelector('#mobile-swipe-zone');
  const pauseButton = root.querySelector('#mobile-pause');

  // Touch wording in menus. Desktop copy stays in index.html.
  const tagline = document.querySelector('.tagline');
  if (tagline) tagline.textContent = 'You run on your own. Swipe to change lane, swipe up to jump, hold to boost. Finish each level to unlock the next.';
  const controlsGrid = document.querySelector('.controls-grid');
  if (controlsGrid) {
    controlsGrid.innerHTML = `
      <span><b>Swipe left / right</b> Change lane</span><span><b>Swipe up</b> Jump</span>
      <span><b>Press and hold</b> Boost while held</span><span><b>Swipe down</b> Slam down</span>
      <span><b>Camera</b> Behind the sail</span><span><b>II</b> Pause</span>`;
  }
  const warning = document.querySelector('.warning');
  if (warning) warning.textContent = 'Straight run to the finish, no laps. Boost through enemies or land on them. Barriers and gaps: jump them.';
  const hint = document.getElementById('controls-hint');
  if (hint) hint.innerHTML = '<b>Swipe</b> lane &nbsp; <b>Swipe up</b> jump &nbsp; <b>Hold</b> boost';
  const mini = document.querySelector('.mini-controls');
  if (mini) mini.textContent = 'Swipe lane · Swipe up jump · Hold boost · Swipe down slam';

  const touches = new Map();
  function refreshBoost() {
    const now = performance.now();
    state.boostHeld = [...touches.values()].some((t) => t.holding || now - t.startAt >= HOLD_MS);
    state.swipeActive = touches.size > 0;
  }
  function onDown(event) {
    if (getMode() !== 'playing') return;
    if (event.clientY < window.innerHeight * TOUCH_ZONE_TOP) return;
    event.preventDefault();
    try { zone.setPointerCapture?.(event.pointerId); } catch { /* synthetic pointer */ }
    touches.set(event.pointerId, {
      startX: event.clientX, startY: event.clientY,
      startAt: performance.now(), holding: false, fired: false,
    });
    refreshBoost();
  }
  function onMove(event) {
    const t = touches.get(event.pointerId);
    if (!t) return;
    event.preventDefault();
    const dx = event.clientX - t.startX;
    const dy = event.clientY - t.startY;
    const threshold = state.thresholdPx();
    if (!t.fired && Math.max(Math.abs(dx), Math.abs(dy)) >= threshold) {
      t.holding = true; // keep holding after a swipe to boost
      if (Math.abs(dx) >= Math.abs(dy)) {
        state.laneQueue = dx > 0 ? 1 : -1;
        state.lastSwipe = dx > 0 ? 'right' : 'left';
      } else if (dy < 0) {
        state.jumpQueued = true;
        state.lastSwipe = 'up';
      } else {
        state.slamQueued = true;
        state.lastSwipe = 'down';
      }
      // Re-arm from here so a second flick in the same touch works.
      t.startX = event.clientX; t.startY = event.clientY;
    }
    refreshBoost();
  }
  function onUp(event) {
    if (!touches.has(event.pointerId)) return;
    event.preventDefault();
    touches.delete(event.pointerId);
    refreshBoost();
  }
  zone.addEventListener('pointerdown', onDown);
  zone.addEventListener('pointermove', onMove);
  zone.addEventListener('pointerup', onUp);
  zone.addEventListener('pointercancel', onUp);
  // Hold-to-boost must engage even with a perfectly still finger.
  setInterval(() => { if (touches.size) refreshBoost(); }, 60);

  pauseButton.addEventListener('pointerdown', (event) => event.stopPropagation());
  pauseButton.addEventListener('click', (event) => { event.stopPropagation(); onPause(); });
  document.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (event) => {
    if (getMode() === 'playing') event.preventDefault();
  }, { passive: false });

  function syncUi() {
    const playing = getMode() === 'playing';
    root.classList.toggle('playing', playing);
    if (!playing && touches.size) { touches.clear(); refreshBoost(); }
    else if (touches.size) refreshBoost();
    requestAnimationFrame(syncUi);
  }
  requestAnimationFrame(syncUi);
  return state;
}
