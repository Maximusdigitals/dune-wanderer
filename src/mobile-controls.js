// Temporary removable mobile playtest controls for Dune Wanderer racing.
//
// Removal: delete this file and src/mobile-controls.css, then remove the
// initMobileControls import/hook and the mobileControls reads in src/main.js.
// The desktop keyboard/mouse game does not depend on this layer.
//
// Kill switch: ?mobileControls=0 disables it, ?mobileControls=1 forces it.
// By default it auto-enables only on coarse-pointer touch devices.
//
// Fixed-button layout (first person, COD style):
// - SAIL pad, fixed bottom-left: the ONLY touch that steers or moves the
//   boat. Push up to sail, left/right to steer, pull down to brake.
// - BOOST button, fixed bottom-right: tap for the gust-dash boost.
// - Everywhere else is look only: drag to turn your head, up to look at
//   buzzards overhead, down to see the board. A look drag never moves
//   the boat and never boosts.
import './mobile-controls.css';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function mobileControlsEnabled() {
  const param = new URLSearchParams(location.search).get('mobileControls');
  if (['0', 'off', 'false', 'no'].includes(param?.toLowerCase())) return false;
  if (['1', 'on', 'true', 'yes'].includes(param?.toLowerCase())) return true;
  return window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && window.matchMedia?.('(hover: none)').matches);
}

export function initMobileControls(options = {}) {
  const state = {
    enabled: mobileControlsEnabled(),
    moveX: 0,
    moveY: 0,
    moveMagnitude: 0,
    joystickActive: false,
    lookYawOffset: 0,
    lookPitchOffset: 0,
    lookSwipeActive: false,
    boosts: 0,
  };
  window.__DUNE_MOBILE_CONTROLS__ = state;
  if (!state.enabled) return state;

  document.body.classList.add('mobile-controls-active');

  const root = document.createElement('div');
  root.id = 'mobile-controls';
  root.innerHTML = `
    <div id="mobile-look-layer" aria-label="Look area: drag anywhere here to look around"></div>
    <div id="mobile-steer" class="mobile-steer" aria-label="SAIL pad: push up to sail, left and right to steer, down to brake"><div class="mobile-steer-knob"></div><span>SAIL</span></div>
    <button id="mobile-boost" class="mobile-boost" type="button" aria-label="Boost: tap for a gust dash">BOOST</button>
    <button id="mobile-pause" class="mobile-button mobile-pause" type="button" aria-label="Pause">II</button>
  `;
  document.getElementById('game-shell').appendChild(root);

  const lookLayer = root.querySelector('#mobile-look-layer');
  const steerEl = root.querySelector('#mobile-steer');
  const steerKnob = root.querySelector('.mobile-steer-knob');
  const boostButton = root.querySelector('#mobile-boost');
  const pauseButton = root.querySelector('#mobile-pause');

  // Touch wording lives here so removing this layer restores desktop copy.
  const startNote = document.querySelector('.start-note');
  if (startNote) startNote.textContent = 'SAIL pad bottom-left steers the boat. Tap BOOST bottom-right for a gust dash. Drag anywhere else to look around, up at buzzards overhead.';
  const controlsGrid = document.querySelector('.controls-grid');
  if (controlsGrid) {
    controlsGrid.innerHTML = `
      <span><b>SAIL pad</b> Push up to sail</span><span><b>SAIL pad</b> Left / right to steer</span>
      <span><b>SAIL pad</b> Pull down to brake</span><span><b>BOOST tap</b> Gust-dash boost</span>
      <span><b>Drag screen</b> Look left, right, up, down</span><span><b>II</b> Pause</span>`;
  }
  const hint = document.getElementById('controls-hint');
  if (hint) hint.innerHTML = '<b>SAIL pad</b> steer &nbsp; <b>BOOST</b> gust dash &nbsp; <b>Drag screen</b> look';
  const miniControls = document.querySelector('.mini-controls');
  if (miniControls) miniControls.textContent = 'SAIL pad steers · BOOST tap for a gust dash · Drag anywhere else to look';

  let steerPointerId = null;
  let lookPointerId = null;
  let lookLastX = 0;
  let lookLastY = 0;

  const isPlaying = () => options.getMode?.() === 'playing';

  function steerCenter() {
    const r = steerEl.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function resetSteer() {
    steerPointerId = null;
    state.joystickActive = false;
    state.moveX = 0;
    state.moveY = 0;
    state.moveMagnitude = 0;
    steerKnob.style.transform = 'translate(-50%, -50%)';
    steerEl.classList.remove('active');
  }
  function updateSteer(clientX, clientY) {
    const center = steerCenter();
    let dx = clientX - center.x;
    let dy = clientY - center.y;
    const len = Math.hypot(dx, dy);
    const radius = 54;
    if (len > radius) {
      dx = dx / len * radius;
      dy = dy / len * radius;
    }
    const rawX = dx / radius;
    const rawY = dy / radius;
    const magnitude = clamp(Math.hypot(rawX, rawY), 0, 1);
    if (magnitude < 0.14) {
      state.moveX = 0;
      state.moveY = 0;
      state.moveMagnitude = 0;
    } else {
      const scaled = (magnitude - 0.14) / 0.86;
      state.moveX = rawX / magnitude * scaled;
      state.moveY = rawY / magnitude * scaled;
      state.moveMagnitude = scaled;
    }
    steerKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }
  function resetLook() {
    lookPointerId = null;
  }
  function applyLookDelta(deltaX, deltaY) {
    // Drag right turns the head right, drag up looks up. Pitch is wide
    // enough to track buzzards circling overhead and low enough to see
    // the board at your feet.
    state.lookYawOffset = clamp(state.lookYawOffset - deltaX * 0.0052, -1.35, 1.35);
    state.lookPitchOffset = clamp(state.lookPitchOffset - deltaY * 0.0048, -0.85, 1.25);
  }

  // LOOK: the whole screen outside the fixed buttons. One finger only;
  // a look drag never moves the boat and never boosts.
  lookLayer.addEventListener('pointerdown', (event) => {
    if (!isPlaying() || lookPointerId !== null) return;
    event.preventDefault();
    lookPointerId = event.pointerId;
    lookLastX = event.clientX;
    lookLastY = event.clientY;
    try { lookLayer.setPointerCapture(event.pointerId); } catch { /* synthetic test events may not capture */ }
  }, { passive: false });
  // Moves and releases are routed on the root by pointer id, not on the
  // element the touch started on: a finger gliding off the SAIL pad keeps
  // steering instead of dropping, and synthetic headless events that
  // cannot capture still route.
  root.addEventListener('pointermove', (event) => {
    if (event.pointerId === lookPointerId) {
      event.preventDefault();
      applyLookDelta(event.clientX - lookLastX, event.clientY - lookLastY);
      lookLastX = event.clientX;
      lookLastY = event.clientY;
    }
    if (event.pointerId === steerPointerId) {
      event.preventDefault();
      updateSteer(event.clientX, event.clientY);
    }
  }, { passive: false });
  root.addEventListener('pointerup', (event) => {
    if (event.pointerId === lookPointerId) resetLook();
    if (event.pointerId === steerPointerId) resetSteer();
  }, { passive: false });
  root.addEventListener('pointercancel', (event) => {
    if (event.pointerId === lookPointerId) resetLook();
    if (event.pointerId === steerPointerId) resetSteer();
  }, { passive: false });

  // SAIL: fixed pad only. A touch that starts anywhere else never
  // reaches this handler, so it cannot steer or move the boat.
  steerEl.addEventListener('pointerdown', (event) => {
    if (!isPlaying() || steerPointerId !== null) return;
    event.preventDefault();
    steerPointerId = event.pointerId;
    state.joystickActive = true;
    steerEl.classList.add('active');
    try { steerEl.setPointerCapture(event.pointerId); } catch { /* synthetic test events may not capture */ }
    updateSteer(event.clientX, event.clientY);
  }, { passive: false });

  // BOOST: fixed button only. Tap for one gust dash; the 2.15 s recharge
  // is shown by dimming the button. Fire on pointerdown so the dash is
  // instant (a click-only button lags a tap and never fires for synthetic
  // pointer events); the click handler below is only the keyboard-activation
  // fallback, guarded so one tap never counts twice.
  let boostFromPointer = false;
  boostButton.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
    boostFromPointer = true;
    if (!isPlaying()) return;
    options.onBoost?.();
    state.boosts++;
  });
  boostButton.addEventListener('click', () => {
    if (boostFromPointer) { boostFromPointer = false; return; }
    if (!isPlaying()) return;
    options.onBoost?.();
    state.boosts++;
  });

  pauseButton.addEventListener('pointerdown', (event) => event.stopPropagation());
  pauseButton.addEventListener('click', () => options.onPause?.());

  document.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (event) => {
    if (isPlaying()) event.preventDefault();
  }, { passive: false });

  function syncUi() {
    const playing = isPlaying();
    root.classList.toggle('playing', playing);
    if (!playing) {
      if (steerPointerId !== null) resetSteer();
      if (lookPointerId !== null) resetLook();
    }
    boostButton.classList.toggle('cooling', playing && options.getDashReady?.() === false);
    requestAnimationFrame(syncUi);
  }
  requestAnimationFrame(syncUi);

  return state;
}
