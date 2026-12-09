# Dune Wanderer

A compact open-world desert action RPG vertical slice for OpenGame Game Jam #1. You are a sandman surfing rolling dunes on a wind-powered board with a sail and a small catapult. Fetch water from oases, deliver it to camp, and beware: one oasis is a mimic with teeth.

## Run locally

```bash
npm install
npm run dev
```

Open the local Vite URL shown in the terminal.

## Build

```bash
npm run build
npm run preview
```

The production build is a static Vite site in `dist/`.

## Controls

- **W or Up:** hold to sail faster
- **A / D or Left / Right:** steer left / right and tilt the board
- **S or Down:** brake
- **Mouse:** move the catapult aim point; the dotted arc and gold ring show where the stone will land
- **Left click or Space:** fire a stone
- **Right click:** fire a fire pot
- **Shift:** gust dash / dodge
- **E:** fetch water, deliver water, rest and resupply
- **Esc:** pause
- **M:** mute

Release **W** to coast. Hold **S** to brake near an oasis, then press **E** to fetch water.

## Temporary mobile playtest controls

Desktop keyboard and mouse is the OpenGame mode. A removable touch layer is included only so the game can be playtested on a phone:

- **Left thumb:** touch anywhere on the left half; a floating pad appears there. Drag to guide the boat, pull down to brake, release and the pad disappears.
- **Right thumb:** touch the right half and pull back like a slingshot. The dotted arc and gold ring show the shot. Release to shoot; a tiny pull cancels.
- **Fire pot:** tap the small Fire pot button to arm the next pull-and-release shot.
- **Dash:** tap Dash, or double-tap the left side.
- **Gold button:** appears only when fetch, deliver, or rest is available.
- **II:** pause.

The layer auto-enables on coarse-pointer touch devices. Use `?mobileControls=1` to force it on, or `?mobileControls=0` to disable it.

To remove it and return to desktop-only: delete `src/mobile-controls.js` and `src/mobile-controls.css`, remove the `initMobileControls` import and hook in `src/main.js`, and remove the `mobileControls` adapter reads in `updateAim`, `updatePlayer`, the start/interact toast wording, the mousedown guard, and the debug export. No desktop movement or combat code needs to change.

## Current slice

- One bounded, dense desert region with procedural rolling dunes, blue sky, bright sun, wind-blown sand, distant mesas, rocks, cacti, bones, palms, ruins, a watchtower, camp, and two oases.
- Sand-sail movement with steering tilt, slope acceleration, wind gusts, braking, gust dash, airtime off crests, landing feedback, crashes, and sand spray.
- Water quest chain: fetch from Sun Oasis, deliver to camp, investigate Mirage Oasis, survive the oasis mimic, fetch revealed water, and deliver it home.
- Catapult combat with mouse aim, arcing stones, explosive fire pots, ammo pickups, damage numbers, stun/knockback effects, XP, score, and level-up choices.
- Encounters: fake oasis mimic with teeth and chase/lunge behaviour, surprise sand maws, dune raptors, spike-shooting cacti, and roaming tornadoes that pull or throw the board.
- Start screen, compact transparent corner HUD, slim compass, small minimap, quest tracker, pause, restart, death/respawn, and quest-complete state.
- Performance-conscious instancing for rocks, cacti, dry grass, bones, and clouds; capped pixel ratio and resize handling.

## Next steps

- Add more water routes and camps so deliveries become a longer campaign.
- Add sail/board upgrades tied to delivered water.
- Add a second mimic variant and a buried ruin interior.
- Tune monster spawn rates and catapult feel from playtests.
- Add controller support only if it does not compromise the desktop mouse/keyboard design.
