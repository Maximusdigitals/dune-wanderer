// Temporary removable mobile playtest controls for Dune Wanderer.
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
// - FIRE button, fixed bottom-right: hold it for rapid fire. Keep holding
//   and glide your finger across the screen to aim while firing.
// - Everywhere else is look only: drag to turn your head, up to look at
//   buzzards overhead, down to see the board and water. A look drag never
//   moves the boat and never fires.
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
    aiming: false,
    firing: false,
    aimHold: false,
    aimScreenX: 0.5,
    aimScreenY: 0.5,
    lookYawOffset: 0,
    lookPitchOffset: 0,
    lookSwipeActive: false,
    shotsFired: 0,
    nextFirePot: false,
  };
  window.__DUNE_MOBILE_CONTROLS__ = state;
  if (!state.enabled) return state;

  document.body.classList.add('mobile-controls-active');

  const root = document.createElement('div');
  root.id = 'mobile-controls';
  root.innerHTML = `
    <div id="mobile-look-layer" aria-label="Look area: drag anywhere here to look around"></div>
    <div id="mobile-steer" class="mobile-steer" aria-label="SAIL pad: push up to sail, left and right to steer, down to brake"><div class="mobile-steer-knob"></div><span>SAIL</span></div>
    <button id="mobile-fire" class="mobile-fire" type="button" aria-label="Fire: hold to shoot, drag to aim while firing">FIRE</button>
    <button id="mobile-quest-log" class="mobile-button mobile-quest-log" type="button" aria-label="Quest log">Quests</button>
    <button id="mobile-pause" class="mobile-button mobile-pause" type="button" aria-label="Pause">II</button>
    <button id="mobile-interact" class="mobile-button mobile-interact hidden" type="button">Fetch water</button>
    <button id="mobile-fire-pot" class="mobile-button mobile-fire-pot" type="button">Fire pot</button>
    <button id="mobile-dash" class="mobile-button mobile-dash" type="button">Dash</button>
  `;
  document.getElementById('game-shell').appendChild(root);

  const lookLayer = root.querySelector('#mobile-look-layer');
  const steerEl = root.querySelector('#mobile-steer');
  const steerKnob = root.querySelector('.mobile-steer-knob');
  const fireButton = root.querySelector('#mobile-fire');
  const pauseButton = root.querySelector('#mobile-pause');
  const questLogButton = root.querySelector('#mobile-quest-log');
  const interactButton = root.querySelector('#mobile-interact');
  const firePotButton = root.querySelector('#mobile-fire-pot');
  const dashButton = root.querySelector('#mobile-dash');

  // Touch wording lives here so removing this layer restores desktop copy.
  const startNote = document.querySelector('.start-note');
  if (startNote) startNote.textContent = 'SAIL pad bottom-left steers the boat. Hold FIRE bottom-right to shoot and drag it to aim. Drag anywhere else to look around, up at buzzards overhead.';
  const controlsGrid = document.querySelector('.controls-grid');
  if (controlsGrid) {
    controlsGrid.innerHTML = `
      <span><b>SAIL pad</b> Push up to sail</span><span><b>SAIL pad</b> Left / right to steer</span>
      <span><b>SAIL pad</b> Pull down to brake</span><span><b>FIRE hold</b> Straight rapid fire</span>
      <span><b>FIRE drag</b> Glide to aim while firing</span><span><b>Drag screen</b> Look left, right, up, down</span>
      <span><b>Gold button</b> Fetch / deliver</span><span><b>II</b> Pause</span>`;
  }
  const hint = document.getElementById('controls-hint');
  if (hint) hint.innerHTML = '<b>SAIL pad</b> steer &nbsp; <b>FIRE hold</b> shoot, drag to aim &nbsp; <b>Drag screen</b> look';
  const miniControls = document.querySelector('.mini-controls');
  if (miniControls) miniControls.textContent = 'SAIL pad steers · FIRE hold shoots, drag to aim · Drag anywhere else to look · Gold button fetch or deliver';

  let steerPointerId = null;
  let lookPointerId = null;
  let lookLastX = 0;
  let lookLastY = 0;
  let firePointerId = null;
  let fireLastX = 0;
  let fireLastY = 0;
  let lastHoldFireAt = 0;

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
  function resetFire() {
    firePointerId = null;
    state.aiming = false;
    state.firing = false;
    state.aimHold = false;
    fireButton.classList.remove('firing');
  }
  function applyLookDelta(deltaX, deltaY) {
    // Drag right turns the head right, drag up looks up. Pitch is wide
    // enough to track buzzards circling overhead and low enough to see
    // the board and water at your feet.
    state.lookYawOffset = clamp(state.lookYawOffset - deltaX * 0.0052, -1.35, 1.35);
    state.lookPitchOffset = clamp(state.lookPitchOffset - deltaY * 0.0048, -0.85, 1.25);
  }
  function tryFire() {
    if (!isPlaying()) return false;
    const firePot = state.nextFirePot;
    state.aimHold = true;
    const fired = options.onFire?.(firePot);
    state.aimHold = false;
    if (fired) {
      state.shotsFired++;
      lastHoldFireAt = performance.now();
      if (firePot) {
        state.nextFirePot = false;
        firePotButton.classList.remove('armed');
      }
    }
    return !!fired;
  }

  // LOOK: the whole screen outside the fixed buttons. One finger only;
  // a look drag never moves the boat and never fires.
  lookLayer.addEventListener('pointerdown', (event) => {
    if (!isPlaying() || lookPointerId !== null) return;
    event.preventDefault();
    lookPointerId = event.pointerId;
    lookLastX = event.clientX;
    lookLastY = event.clientY;
    try { lookLayer.setPointerCapture(event.pointerId); } catch { /* synthetic test events may not capture */ }
  }, { passive: false });
  // Moves and releases are routed on the root by pointer id, not on the
  // element the touch started on: a finger gliding off the FIRE button
  // (or off the SAIL pad) keeps aiming / steering instead of dropping,
  // and synthetic headless events that cannot capture still route.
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
    if (event.pointerId === firePointerId) {
      event.preventDefault();
      applyLookDelta(event.clientX - fireLastX, event.clientY - fireLastY);
      fireLastX = event.clientX;
      fireLastY = event.clientY;
    }
  }, { passive: false });
  root.addEventListener('pointerup', (event) => {
    if (event.pointerId === lookPointerId) resetLook();
    if (event.pointerId === steerPointerId) resetSteer();
    if (event.pointerId === firePointerId) resetFire();
  }, { passive: false });
  root.addEventListener('pointercancel', (event) => {
    if (event.pointerId === lookPointerId) resetLook();
    if (event.pointerId === steerPointerId) resetSteer();
    if (event.pointerId === firePointerId) resetFire();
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

  // FIRE: fixed button only. Hold it for rapid fire, then glide the same
  // finger across the screen to aim while it keeps firing. Capture keeps
  // the touch on this button even after it leaves the button's box.
  fireButton.addEventListener('pointerdown', (event) => {
    if (!isPlaying() || firePointerId !== null) return;
    event.preventDefault();
    firePointerId = event.pointerId;
    fireLastX = event.clientX;
    fireLastY = event.clientY;
    state.aiming = true;
    state.firing = true;
    fireButton.classList.add('firing');
    try { fireButton.setPointerCapture(event.pointerId); } catch { /* synthetic test events may not capture */ }
    tryFire();
  }, { passive: false });

  for (const button of [pauseButton, questLogButton, interactButton, firePotButton, dashButton]) {
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
  }
  pauseButton.addEventListener('click', () => options.onPause?.());
  questLogButton.addEventListener('click', () => options.onQuestLog?.());
  interactButton.addEventListener('click', () => options.onInteract?.());
  dashButton.addEventListener('click', () => options.onDash?.());
  firePotButton.addEventListener('click', () => {
    state.nextFirePot = !state.nextFirePot;
    firePotButton.classList.toggle('armed', state.nextFirePot);
  });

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
      if (firePointerId !== null) resetFire();
    }
    // Hold-to-fire repeats while the FIRE button is held, including
    // while the finger glides across the screen to aim.
    if (playing && state.firing && performance.now() - lastHoldFireAt > 140) tryFire();
    const label = playing ? options.getInteractLabel?.() : '';
    interactButton.classList.toggle('hidden', !label);
    if (label) interactButton.textContent = label;
    dashButton.classList.toggle('cooling', playing && options.getDashReady?.() === false);
    const pots = options.getFirePots?.();
    firePotButton.textContent = state.nextFirePot ? 'Fire pot ready' : `Fire pot${Number.isFinite(pots) ? ` ${pots}` : ''}`;
    requestAnimationFrame(syncUi);
  }
  requestAnimationFrame(syncUi);

  return state;
}
