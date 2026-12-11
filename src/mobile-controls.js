// Temporary removable mobile playtest controls for Dune Wanderer.
//
// Removal: delete this file and src/mobile-controls.css, then remove the
// initMobileControls import/hook and the mobileControls reads in src/main.js.
// The desktop keyboard/mouse game does not depend on this layer.
//
// Kill switch: ?mobileControls=0 disables it, ?mobileControls=1 forces it.
// By default it auto-enables only on coarse-pointer touch devices.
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
    aimScreenX: 0.72,
    aimScreenY: 0.42,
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
    <div class="mobile-zone mobile-zone-left" aria-label="Left touch pad area"></div>
    <div class="mobile-zone mobile-zone-right" aria-label="Right aim area"></div>
    <div id="mobile-joystick" class="mobile-joystick hidden"><div class="mobile-joystick-knob"></div><span>SAIL</span></div>
    <div id="mobile-aim" class="mobile-aim hidden">
      <div class="mobile-aim-line"></div>
      <div class="mobile-aim-anchor"></div>
      <div class="mobile-aim-knob"></div>
      <div class="mobile-aim-power">FIRE</div>
    </div>
    <button id="mobile-quest-log" class="mobile-button mobile-quest-log" type="button" aria-label="Quest log">Quests</button>
    <button id="mobile-pause" class="mobile-button mobile-pause" type="button" aria-label="Pause">II</button>
    <button id="mobile-interact" class="mobile-button mobile-interact hidden" type="button">Fetch water</button>
    <button id="mobile-fire-pot" class="mobile-button mobile-fire-pot" type="button">Fire pot</button>
    <button id="mobile-dash" class="mobile-button mobile-dash" type="button">Dash</button>
  `;
  document.getElementById('game-shell').appendChild(root);

  const joystickEl = root.querySelector('#mobile-joystick');
  const joystickKnob = root.querySelector('.mobile-joystick-knob');
  const aimEl = root.querySelector('#mobile-aim');
  const aimLine = root.querySelector('.mobile-aim-line');
  const aimAnchor = root.querySelector('.mobile-aim-anchor');
  const aimKnob = root.querySelector('.mobile-aim-knob');
  const aimPowerEl = root.querySelector('.mobile-aim-power');
  const pauseButton = root.querySelector('#mobile-pause');
  const questLogButton = root.querySelector('#mobile-quest-log');
  const interactButton = root.querySelector('#mobile-interact');
  const firePotButton = root.querySelector('#mobile-fire-pot');
  const dashButton = root.querySelector('#mobile-dash');

  // Touch wording lives here so removing this layer restores desktop copy.
  const startNote = document.querySelector('.start-note');
  if (startNote) startNote.textContent = 'Left thumb pulls the rope to turn the sail. Hold the right side for straight rapid fire. Swipe right side to look around.';
  const controlsGrid = document.querySelector('.controls-grid');
  if (controlsGrid) {
    controlsGrid.innerHTML = `
      <span><b>Left thumb</b> Pull the rope to turn</span><span><b>Push up</b> Sail faster</span>
      <span><b>Pull down</b> Brake</span><span><b>Right hold</b> Straight rapid fire</span>
      <span><b>Right swipe</b> Look left, right, up, down</span><span><b>Fire pot</b> Tap, then tap right side</span>
      <span><b>Gold button</b> Fetch / deliver</span><span><b>II</b> Pause</span>`;
  }
  const hint = document.getElementById('controls-hint');
  if (hint) hint.innerHTML = '<b>Left</b> pull rope to turn &nbsp; <b>Right hold</b> rapid fire &nbsp; <b>Right swipe</b> look';
  const miniControls = document.querySelector('.mini-controls');
  if (miniControls) miniControls.textContent = 'Left thumb pull rope to turn · Push up sail · Pull down brake · Right hold fire · Right swipe look · Gold button fetch or deliver';

  let joystickPointerId = null;
  let joystickStart = null;
  let aimPointerId = null;
  let aimStart = null;
  let aimCurrent = null;
  let aimLastX = 0;
  let aimLastY = 0;
  let lastHoldFireAt = 0;
  let lastLeftTap = { time: 0, x: 0, y: 0 };

  const isPlaying = () => options.getMode?.() === 'playing';

  function resetJoystick() {
    joystickPointerId = null;
    joystickStart = null;
    state.joystickActive = false;
    state.moveX = 0;
    state.moveY = 0;
    state.moveMagnitude = 0;
    joystickEl.classList.add('hidden');
  }
  function resetAim() {
    aimPointerId = null;
    aimStart = null;
    aimCurrent = null;
    state.aiming = false;
    state.firing = false;
    state.aimHold = false;
    state.lookSwipeActive = false;
    aimEl.classList.add('hidden');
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
  function updateJoystickVisual(dx, dy) {
    joystickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }
  function updateAimVisual() {
    if (!aimCurrent) return;
    aimAnchor.style.left = `${aimCurrent.x}px`;
    aimAnchor.style.top = `${aimCurrent.y}px`;
    aimKnob.style.left = `${aimCurrent.x}px`;
    aimKnob.style.top = `${aimCurrent.y}px`;
    aimLine.style.display = 'none';
    aimPowerEl.style.left = `${aimCurrent.x}px`;
    aimPowerEl.style.top = `${aimCurrent.y - 42}px`;
    aimPowerEl.textContent = state.lookSwipeActive ? 'LOOK' : 'FIRE';
  }
  function setAimFromTouch() {
    if (!aimCurrent) return;
    state.aimScreenX = clamp(aimCurrent.x / window.innerWidth, 0.02, 0.98);
    state.aimScreenY = clamp(aimCurrent.y / window.innerHeight, 0.02, 0.98);
    updateAimVisual();
  }

  root.addEventListener('pointerdown', (event) => {
    if (!isPlaying()) return;
    if (event.target.closest('button')) return;
    event.preventDefault();
    const x = event.clientX;
    const y = event.clientY;
    try { root.setPointerCapture(event.pointerId); } catch { /* synthetic test events may not capture */ }
    if (x < window.innerWidth / 2 && joystickPointerId === null) {
      const now = performance.now();
      if (now - lastLeftTap.time < 340 && Math.hypot(x - lastLeftTap.x, y - lastLeftTap.y) < 70) options.onDash?.();
      lastLeftTap = { time: now, x, y };
      joystickPointerId = event.pointerId;
      joystickStart = { x, y };
      state.joystickActive = true;
      joystickEl.style.left = `${x}px`;
      joystickEl.style.top = `${y}px`;
      joystickEl.classList.remove('hidden');
      updateJoystickVisual(0, 0);
    } else if (x >= window.innerWidth / 2 && aimPointerId === null) {
      aimPointerId = event.pointerId;
      aimStart = { x, y };
      aimCurrent = { x, y };
      aimLastX = x;
      aimLastY = y;
      state.aiming = true;
      state.firing = true;
      state.lookSwipeActive = false;
      aimEl.classList.remove('hidden');
      setAimFromTouch();
      tryFire();
    }
  }, { passive: false });

  root.addEventListener('pointermove', (event) => {
    if (event.pointerId === joystickPointerId && joystickStart) {
      event.preventDefault();
      let dx = event.clientX - joystickStart.x;
      let dy = event.clientY - joystickStart.y;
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
      updateJoystickVisual(dx, dy);
    }
    if (event.pointerId === aimPointerId && aimStart) {
      event.preventDefault();
      const dxTotal = event.clientX - aimStart.x;
      const dyTotal = event.clientY - aimStart.y;
      // A real swipe in any direction switches this touch from firing to
      // looking, so the player can sweep the view around and then tap again
      // to fire from the new aim. Firing stays off while looking.
      if (!state.lookSwipeActive && Math.hypot(dxTotal, dyTotal) > 30) {
        state.lookSwipeActive = true;
        state.firing = false;
      }
      if (state.lookSwipeActive) {
        const deltaX = event.clientX - aimLastX;
        const deltaY = event.clientY - aimLastY;
        state.lookYawOffset = clamp(state.lookYawOffset - deltaX * 0.0048, -1.15, 1.15);
        state.lookPitchOffset = clamp(state.lookPitchOffset - deltaY * 0.0038, -0.55, 0.5);
      }
      aimLastX = event.clientX;
      aimLastY = event.clientY;
      aimCurrent = { x: event.clientX, y: event.clientY };
      setAimFromTouch();
    }
  }, { passive: false });

  function endPointer(event, cancelled = false) {
    if (event.pointerId === joystickPointerId) resetJoystick();
    if (event.pointerId === aimPointerId) {
      // Tap/hold already fired on touch down. Release never adds a shot.
      resetAim();
    }
  }
  root.addEventListener('pointerup', (event) => endPointer(event, false), { passive: false });
  root.addEventListener('pointercancel', (event) => endPointer(event, true), { passive: false });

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
      if (joystickPointerId !== null) resetJoystick();
      if (aimPointerId !== null) resetAim();
    }
    if (playing && state.firing && !state.lookSwipeActive && performance.now() - lastHoldFireAt > 140) tryFire();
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
