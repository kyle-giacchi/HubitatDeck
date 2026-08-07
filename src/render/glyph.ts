import type { Device } from "../hubitat/types";
import { thresholdFor } from "./style";

/**
 * Built-in key glyphs, as SVG path data on a 24x24 box.
 *
 * Not files: `icon.ts` builds its SVG as a string with no DOM and no asset
 * loading, and a path here costs nothing at runtime and nothing to ship.
 */
export const GLYPHS = {
  bulbOff: "M12 3a6 6 0 0 1 3 11.2V17H9v-2.8A6 6 0 0 1 12 3zM9 19h6v2H9z",
  /** Rays are the "energized" mark. A hollowed-out bulb would have said the
   *  same thing, but reversing an arc's sweep to punch the hole is the one
   *  construction here that silently draws a solid brick. */
  bulbOn:
    "M12 3a6 6 0 0 1 3 11.2V17H9v-2.8A6 6 0 0 1 12 3zM9 19h6v2H9zM1.2 11.2h3v1.6h-3zM19.8 11.2h3v1.6h-3zM2.4 4.2L4.2 2.4 6.2 4.4 4.4 6.2zM19.8 2.4L21.6 4.2 19.6 6.2 17.8 4.4z",
  /** Blocky "OFF", built the same way as every other glyph here — solid rects,
   *  no stroke, no font. A plug said "this is a smart outlet"; a switch can be
   *  a bulb, a fan, or anything else with no on/off shape of its own, so the
   *  state itself, spelled out, is the only honest icon. */
  switchOff:
    "M1 4h7v2H1zM1 18h7v2H1zM1 4h2v16H1zM6 4h2v16H6zM9 4h2v16H9zM9 4h6v2H9zM9 10.5h5v2H9zM16 4h2v16H16zM16 4h6v2H16zM16 10.5h5v2H16z",
  /** "ON", same construction: a hollow square for the O, two bars and a
   *  diagonal for the N. */
  switchOn:
    "M2 4h9v2.5H2zM2 17.5h9v2.5H2zM2 4h2.5v16H2zM8.5 4h2.5v16H8.5zM13 4h2.5v16H13zM19.5 4h2.5v16H19.5zM13 4L16 4L22 20L19 20Z",
  lockLocked: "M6 10h12v11H6zM9 10V7a3 3 0 0 1 6 0v3h-2V7a1 1 0 0 0-2 0v3z",
  /** The same body, shackle swung off to the left and standing open. */
  lockOpen: "M6 10h12v11H6zM6 10V7a3 3 0 0 1 6 0v1.5h-2V7a1 1 0 0 0-2 0v3z",
  contactClosed: "M4 3h16v18H4zM16 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z",
  /** Frame as a hole, then the door as a panel swung into it — the panel winds
   *  with the frame's outer edge, so it fills the hole back in where it sits. */
  contactOpen: "M4 3h16v18H4zM6 5v14h12V5zM6 5l8 2.4v9.2L6 19z",
  // A person standing still — the resting state of a motion sensor. The obvious
  // "dot with arcs fanning out above it" is the wifi icon, not a motion icon,
  // and reads as wifi on a key.
  motionStill:
    "M12 1.8a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2zM10.1 8h3.8v7h-3.8zM7.9 8.4h1.7v6.4H7.9zM14.4 8.4h1.7v6.4h-1.7zM10.1 15h1.6v7.2h-1.6zM12.3 15h1.6v7.2h-1.6z",
  /** The same person running, seen from the side: torso leaning into the
   *  stride, both arms and both legs bent at the joint. Straight limbs
   *  fanned out from a front-on figure read as a starfish, not as running. */
  motionActive:
    "M14.6 1.1a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6zM12.4 5.2L15.4 6.2 13.5 13.4 10.9 12.7zM13.91 7.89L14.89 6.51 17.69 8.51 16.71 9.89zM17.94 9.62L16.46 8.78 18.06 5.98 19.54 6.82zM12.09 6.72L13.11 8.08 9.91 10.48 8.89 9.12zM8.59 10.07L10.21 9.53 11.41 13.13 9.79 13.67zM12.24 13.49L13.36 11.71 17.16 14.11 16.04 15.89zM15.65 15.3L17.55 14.7 18.95 19.1 17.05 19.7zM16.8 19.4h3.4v1.9h-3.4zM10.99 12.13L12.61 13.47 9.81 16.87 8.19 15.53zM8.21 15.67L9.79 16.73 7.39 20.33 5.81 19.27zM4.6 19.5h3.2v1.9H4.6z",
  waterDry: "M12 3s6 6.5 6 10.5A6 6 0 0 1 6 13.5C6 9.5 12 3 12 3z",
  /** The same drop, now with something under it. */
  waterWet:
    "M12 3s6 6.5 6 10.5A6 6 0 0 1 6 13.5C6 9.5 12 3 12 3zM3.5 20h17v1.4h-17zM7 22.2h10v1.4H7z",
  // Hollow house: the walls clockwise, the interior counter-clockwise so the
  // winding subtracts it. Empty is the away state — nobody home.
  presenceAway: "M12 2.5L21 10.5V21H3V10.5zM12 5.6L5.2 11.6V18.8H18.8V11.6z",
  /** The same house with someone inside it. */
  presenceHome:
    "M12 2.5L21 10.5V21H3V10.5zM12 5.6L5.2 11.6V18.8H18.8V11.6zM12 7.7a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8zM12 12.1c2.5 0 4.2 1.7 4.2 4.1V18H7.8v-1.8c0-2.4 1.7-4.1 4.2-4.1z",
  /** Idle: mercury half up the stem. The second subpath winds against the body,
   *  so it is a hole — its height is the reading, and the two active forms move
   *  it. Colour comes from the ring, so heat and cool need an arrow to differ. */
  thermostatIdle: "M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0zM11 5a1 1 0 0 1 2 0v6h-2z",
  /** Stem full, arrow up. */
  thermostatHeat:
    "M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0zM20.4 4.4L22.4 7.6H21.2V12H19.6V7.6H18.4z",
  /** Stem down to the bulb, arrow down. */
  thermostatCool:
    "M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0zM11 5a1 1 0 0 1 2 0v8h-2zM20.4 12L18.4 8.8H19.6V4.4H21.2V8.8H22.4z",
  fanOff: "M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM12 3c3 0 4 2 4 3.5S14 9 12 10.5C12 7 11 3 12 3zM21 12c0 3-2 4-3.5 4S15 14 13.5 12.5C17 12.5 21 11 21 12zM12 21c-3 0-4-2-4-3.5S10 15 12 13.5C12 17 13 21 12 21zM3 12c0-3 2-4 3.5-4S9 10 10.5 11.5C7 11.5 3 13 3 12z",
  /** The same blades with two motion ticks outside them. */
  fanOn: "M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM12 3c3 0 4 2 4 3.5S14 9 12 10.5C12 7 11 3 12 3zM21 12c0 3-2 4-3.5 4S15 14 13.5 12.5C17 12.5 21 11 21 12zM12 21c-3 0-4-2-4-3.5S10 15 12 13.5C12 17 13 21 12 21zM3 12c0-3 2-4 3.5-4S9 10 10.5 11.5C7 11.5 3 13 3 12zM20.4 4.6a11 11 0 0 1 2.4 5.2l-1.6.3a9.4 9.4 0 0 0-2-4.4zM3.6 19.4a11 11 0 0 1-2.4-5.2l1.6-.3a9.4 9.4 0 0 0 2 4.4z",
  /** Slats and a tilt cord — a venetian blind. Open is the stack gathered up
   *  under the headrail; the two closed forms spread it down the window. */
  blindOpen: "M3 3h18v2H3zM4 5.6h16v1.2H4zM4 7.2h16v1.2H4zM4 8.8h16v1.2H4zM11 11h2v3h-2z",
  blindMid: "M3 3h18v2H3zM4 6h16v1.6H4zM4 8.8h16v1.6H4zM4 11.6h16v1.6H4zM11 14.4h2v3h-2z",
  blindClosed: "M3 3h18v2H3zM4 6h16v3H4zM4 10h16v3H4zM4 14h16v3H4zM11 18h2v3h-2z",
  /** A framed window with the fabric drawn part-way down, and its pull. The
   *  slat stack alone reads as a list icon; the frame is what makes it a
   *  window. The frame's interior is a hole; the fabric winds with the frame,
   *  so it fills back in exactly as far as it hangs. */
  shadeOpen: "M3 3h18v18H3zM5 5v14h14V5zM5 5h14v3H5zM11.5 8h1v3h-1zM10.8 10.5h2.4v1.6h-2.4z",
  shadeMid: "M3 3h18v18H3zM5 5v14h14V5zM5 5h14v8H5zM11.5 13h1v3.5h-1zM10.8 16h2.4v1.6h-2.4z",
  /** Not the full 14: the last strip of window is what keeps it a window and
   *  not a slab, and it is where the pull has to sit. */
  shadeClosed: "M3 3h18v18H3zM5 5v14h14V5zM5 5h14v12H5zM10.8 17h2.4v1.6h-2.4z",
  // Shell, then the window as a reversed (hole) subpath, then the charge bar
  // inside it. Drawing the window in the same direction as the shell made it
  // a solid brick: same winding unions, it does not subtract.
  batteryMid: "M4 8h14v8H4zM6 10v4h10v-4zM6 10h8v4H6zM18 10h3v4h-3z",
  /** Bar at half the window, so 21-50% is visibly emptier than 51-89%. */
  batteryHalf: "M4 8h14v8H4zM6 10v4h10v-4zM6 10h5v4H6zM18 10h3v4h-3z",
  /** Same shell and window, bar shrunk to a sliver against the left wall. */
  batteryLow: "M4 8h14v8H4zM6 10v4h10v-4zM6 10h2v4H6zM18 10h3v4h-3z",
  /** Same shell and window, bar filling the window edge to edge. */
  batteryFull: "M4 8h14v8H4zM6 10v4h10v-4zM6 10h10v4H6zM18 10h3v4h-3z",
  // A bezel (outer square minus a reversed-winding hole), then a smaller
  // filled cap floating in the hole — a physical push button, seen face-on.
  button: "M3 3h18v18H3zM7 7v10h10v-10zM9 9h6v6H9z",
  /** A bolt: fired once, not held — the shape for "trigger" everywhere else
   *  this kind of one-shot action shows up. Always this action's default; it
   *  never goes through BY_CAPABILITY below, so it never has to out-rank
   *  Switch for a scene activator device. */
  scene: "M13 2L3 14H12L11 22L21 10H12Z",
  // A ceiling-mounted puck seen from below, grille lines across it.
  smokeClear: "M5 13a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM7 10h10v1.2H7zM7 12.9h10v1.2H7zM7 15.8h10v1.2H7z",
  /** Two smooth wisps rising off the puck. */
  smokeDetected:
    "M5 13a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM7 10h10v1.2H7zM7 12.9h10v1.2H7zM7 15.8h10v1.2H7zM10 8.5c1.8-1.4-1.2-2.6.5-4.4C12 2.6 12.7 1.3 12.2 0c1 1 1.6 2.2.9 3.4-1.5 1.8 1.4 3-.4 4.7-.8.7-1.3 1.2-1.7 1.7zM13.2 8c1.4-1.6-1-2.4 1-4C15 3.2 15.5 2 15 0.8c.9.8 1.4 1.9.7 3-1.3 1.5 1 2.5-.7 4.1-.6.6-1 .9-1.8 1.1z",
  // A hexagonal gas-detector body — distinct silhouette from the round smoke
  // puck, since combo smoke+CO alarms report both capabilities.
  carbonMonoxideClear: "M12 5L19 9V17L12 21L5 17V9ZM7 11h10v1.2H7zM7 13.4h10v1.2H7zM7 15.8h10v1.2H7z",
  /** An 8-point spark badge at the shoulder — the same badge as `tamperDetected`. */
  carbonMonoxideDetected:
    "M12 5L19 9V17L12 21L5 17V9ZM7 11h10v1.2H7zM7 13.4h10v1.2H7zM7 15.8h10v1.2H7zM16.5 1.5h5v5h-5zM19 0.5L22.5 4L19 7.5L15.5 4Z",
  // A plain sensor puck: no shape of its own until it moves.
  accelerationStill: "M6 6h12v12H6z",
  /** The puck flying apart at all four corners. */
  accelerationActive:
    "M6 6h12v12H6zM0 0h3v3H0zM21 0h3v3H21zM0 21h3v3H0zM21 21h3v3H21zM0.9 3.9L3.9 0.9 5.6 2.6 2.6 5.6zM20.4 2.6L22.1 0.9 23.1 3.9 20.4 5.6zM0.9 20.1L2.6 18.4 5.6 21.4 3.9 23.1zM18.4 21.4L21.4 18.4 23.1 20.1 20.1 23.1z",
  /** Same puck, same corner-burst construction as `accelerationStill` — a
   *  separate glyph because Hubitat's ShockSensor reports its own `shock`
   *  attribute rather than `acceleration`, and VARIANTS is keyed one
   *  attribute per glyph. */
  shockStill: "M6 6h12v12H6z",
  shockActive:
    "M6 6h12v12H6zM0 0h3v3H0zM21 0h3v3H21zM0 21h3v3H0zM21 21h3v3H21zM0.9 3.9L3.9 0.9 5.6 2.6 2.6 5.6zM20.4 2.6L22.1 0.9 23.1 3.9 20.4 5.6zM0.9 20.1L2.6 18.4 5.6 21.4 3.9 23.1zM18.4 21.4L21.4 18.4 23.1 20.1 20.1 23.1z",
  tamperSecure: "M12 2L20 5V11C20 16 16.5 20 12 22C7.5 20 4 16 4 11V5Z",
  /** The same 8-point spark badge as `carbonMonoxideDetected`, at the shoulder. */
  tamperDetected:
    "M12 3L19 5.6V11C19 15.5 16 19 12 21C8 19 5 15.5 5 11V5.6ZM17.5 1h5v5h-5zM20 0L23.5 3.5L20 7L16.5 3.5Z",
  // A speaker cone, silent.
  soundQuiet: "M4 9h4l6-5v16l-6-5H4z",
  /** The same cone with a sound wave banded off its corner. */
  soundDetected:
    "M4 9h4l6-5v16l-6-5H4zM15.5 4.5a8.5 8.5 0 0 1 0 15l-1.4-1.9a6.2 6.2 0 0 0 0-11.2zM17.8 6.5c2.3 1.9 2.3 9.1 0 11z",
  // A speaker *cabinet* seen face-on: shell, interior punched out, tweeter and
  // woofer floating in it. Not the `soundQuiet` cone — that silhouette belongs
  // to the sound sensor, and a Sonos next to a glass-break detector has to be
  // tellable apart at key size, the same reason the CO alarm is a hexagon.
  speakerOff:
    "M4 2h14v20H4zM6 4v16h10V4zM11 5.8a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4zM11 11.3a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4z",
  /** The same cabinet with two waves off its edge — the fanOn treatment: the
   *  silhouette does not change, something is just coming out of it now. */
  speakerOn:
    "M4 2h14v20H4zM6 4v16h10V4zM11 5.8a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4zM11 11.3a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4zM20 9a6 6 0 0 1 0 6l-1.2-0.7a4.6 4.6 0 0 0 0-4.6zM22 6.6a9.5 9.5 0 0 1 0 10.8l-1.3-0.8a8 8 0 0 0 0-9.2z",
  // A ball valve: pipe on both sides, body in the middle, lever on top.
  // Crossways over the pipe reads "shut" the way a real handle does.
  valveClosed: "M1 11h6v2H1zM17 11h6v2H17zM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM11 2h2v5h-2z",
  /** Same body, lever swung down flush with the pipe — open. */
  valveOpen: "M1 11h6v2H1zM17 11h6v2H17zM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM9.5 5h5v2h-5z",
  // An interior door: frame, panel filling it, knob punched out of the panel
  // (wound against it, the same subtract trick as `batteryMid`'s window). A
  // DoorControl device was drawing the garage door, which is a different thing
  // in the same house.
  doorClosed: "M4 3h16v18H4zM6 5v14h12V5zM6 5h12v14H6zM9.2 11.4v2.2h-1.6v-2.2z",
  /** The same door swung open into the room, knob on the swinging edge. */
  doorOpen: "M4 3h16v18H4zM6 5v14h12V5zM6 5L13 7.2V16.8L6 19zM12.1 11.6v2.2h-1.4v-2.2z",
  // Frame plus panelled door filling it, same hole-and-fill construction as
  // `shadeOpen`/`blindOpen` above.
  garageDoorClosed: "M4 3h16v18H4zM6 5v14h12V5zM6 7h12v1H6zM6 10h12v1H6zM6 13h12v1H6zM6 16h12v1H6z",
  /** The door drawn up into the top of the frame. */
  garageDoorOpen: "M4 3h16v18H4zM6 5v14h12V5zM6 5h12v3H6z",
} as const;

export type GlyphName = keyof typeof GLYPHS;

/** In table order, for the property inspector's option list. */
export const GLYPH_NAMES = Object.keys(GLYPHS) as GlyphName[];

/** The **families** the property inspector's "Icon" picker offers: one entry
 *  per device shape, named by its resting glyph. The state variants (bulb on,
 *  lock open, battery low) are not choices — `glyphFor` swaps to them from the
 *  device's own state, so picking "Bulb" gets both halves of the pair. Kept
 *  next to `GLYPHS` so a new family ships with its label instead of a picker
 *  edit three files away. */
const FAMILIES: Array<[GlyphName, string]> = [
  ["bulbOff", "Bulb"],
  ["switchOff", "Switch"],
  ["lockLocked", "Lock"],
  ["contactClosed", "Door / window"],
  ["motionStill", "Motion"],
  ["waterDry", "Leak"],
  ["presenceAway", "Presence"],
  ["thermostatIdle", "Thermostat"],
  ["fanOff", "Fan"],
  ["blindOpen", "Blind"],
  ["shadeOpen", "Shade"],
  ["batteryMid", "Battery"],
  ["button", "Button"],
  ["scene", "Scene"],
  ["smokeClear", "Smoke"],
  ["carbonMonoxideClear", "Carbon monoxide"],
  ["accelerationStill", "Vibration"],
  ["shockStill", "Shock"],
  ["tamperSecure", "Tamper"],
  ["soundQuiet", "Sound"],
  ["speakerOff", "Speaker"],
  ["valveClosed", "Valve"],
  ["doorClosed", "Door"],
  ["garageDoorClosed", "Garage door"],
];

/** The picker's option list. A settings file naming a variant directly still
 *  resolves — `glyphFor` accepts any key of `GLYPHS` — it just isn't offered. */
export const GLYPH_OPTIONS: Array<{ value: GlyphName; label: string }> = FAMILIES.map(
  ([value, label]) => ({ value, label }),
);

/** One capability's defaults: the resting **Glyph** for its family, and the
 *  **Primary Attribute** a key on this device is about. Either may be absent —
 *  a thermometer has an attribute and no glyph, a button has a glyph and no
 *  attribute worth printing. */
type CapabilityRow = [capability: string, glyph?: GlyphName, attribute?: string];

/**
 * Capability → its glyph family and Primary Attribute, **first match wins**.
 *
 * The order is the whole correctness story. A dimmer bulb reports `Switch` as
 * well as `SwitchLevel`, and a battery deadbolt reports `Battery` as well as
 * `Lock`; in both cases the less specific capability must lose. Reordering this
 * array is a behaviour change, not a tidy-up.
 *
 * One table rather than two so a device's icon and its attribute cannot
 * disagree about which capability won — see CONTEXT.md, "Primary Attribute".
 */
const BY_CAPABILITY: CapabilityRow[] = [
  ["Lock", "lockLocked", "lock"],
  // Above the bulbs: shade drivers routinely implement SwitchLevel to drive
  // position, and a blind reports WindowShade as well as WindowBlind.
  // `position`, not `windowShade`, is the reading worth printing — "60%" says
  // more than "Part Open" — while the glyph still swaps on `windowShade`.
  ["WindowBlind", "blindOpen", "position"],
  ["WindowShade", "shadeOpen", "position"],
  // Garage operators and valve actuators sometimes expose a legacy Switch
  // too; the dedicated state is the more useful read.
  ["GarageDoorControl", "garageDoorClosed", "door"],
  ["DoorControl", "doorClosed", "door"],
  ["Valve", "valveClosed", "valve"],
  // Above the bulbs, for the same reason the shades are: a fan controller
  // drives its speed through SwitchLevel and reports plain Switch as well, so
  // ranked below them every real fan draws a light bulb.
  // `switch`, not `speed`: same reasoning as the fan's VARIANTS entry below —
  // nothing in ATTRIBUTE_STYLES reads a fan speed yet.
  ["FanControl", "fanOff", "switch"],
  ["ColorControl", "bulbOff", "level"],
  ["ColorTemperature", "bulbOff", "level"],
  ["SwitchLevel", "bulbOff", "level"],
  // The temperature, not the operating state: what a thermostat key is *for*
  // is the number. The operating state still drives the glyph via VARIANTS.
  ["Thermostat", "thermostatIdle", "temperature"],
  ["ContactSensor", "contactClosed", "contact"],
  // Above Motion: some presence sensors (e.g. combo motion+presence devices)
  // report MotionSensor too, and presence is the more specific read.
  ["PresenceSensor", "presenceAway", "presence"],
  ["MotionSensor", "motionStill", "motion"],
  ["WaterSensor", "waterDry", "water"],
  // A combo smoke+CO alarm reports both; there is no real "more specific"
  // side to that pair, so this is just a pick, not a specificity ranking.
  ["SmokeDetector", "smokeClear", "smoke"],
  ["CarbonMonoxideDetector", "carbonMonoxideClear", "carbonMonoxide"],
  ["SoundSensor", "soundQuiet", "sound"],
  ["Switch", "switchOff", "switch"],
  // Below Switch: a Scene Activator reports PushableButton too, and its
  // switch state is the more useful thing to show. No attribute: `pushed` is
  // an event, not a reading a key can rest on.
  ["PushableButton", "button"],
  // Below the sensor types above: a contact or motion multi-sensor commonly
  // adds AccelerationSensor/TamperAlert as a secondary flag, and the primary
  // reading it was bought for must not lose its icon to that flag. Only a
  // device with no more specific capability falls through to these — the
  // same reasoning that seats Battery last.
  ["AccelerationSensor", "accelerationStill", "acceleration"],
  ["ShockSensor", "shockStill", "shock"],
  ["TamperAlert", "tamperSecure", "tamper"],
  // The meters: a Primary Attribute and deliberately no glyph, because the
  // number *is* the key (see `glyphFor`). Above Battery so a thermometer with
  // a coin cell reads as a thermometer rather than as a battery gauge — the
  // same "the reading it was bought for wins" rule as the flags above.
  ["TemperatureMeasurement", undefined, "temperature"],
  ["RelativeHumidityMeasurement", undefined, "humidity"],
  ["IlluminanceMeasurement", undefined, "illuminance"],
  ["PowerMeter", undefined, "power"],
  ["EnergyMeter", undefined, "energy"],
  ["VoltageMeasurement", undefined, "voltage"],
  ["Battery", "batteryMid", "battery"],
];

/**
 * Glyphs that change with their device's state: `[attribute, value → glyph]`.
 *
 * Keyed by the resting glyph the capability table already chose, so the swap
 * can only ever happen for a device that earned that glyph — a thermostat that
 * happens to report `presence` does not turn into a house. A value that is not
 * in the map — including a missing attribute — leaves the resting glyph, which
 * is why every base here is the state a device is in most of the time.
 *
 * A map rather than a single value because a shade has three states, not two.
 * Only for attributes that read as an enum: a numeric one swaps its glyph
 * through its **Threshold Ladder** in `style.ts` instead — see `glyphFor`.
 */
const VARIANTS: Partial<Record<GlyphName, [string, Partial<Record<string, GlyphName>>]>> = {
  bulbOff: ["switch", { on: "bulbOn" }],
  switchOff: ["switch", { on: "switchOn" }],
  lockLocked: ["lock", { unlocked: "lockOpen" }],
  contactClosed: ["contact", { open: "contactOpen" }],
  waterDry: ["water", { wet: "waterWet" }],
  motionStill: ["motion", { active: "motionActive" }],
  presenceAway: ["presence", { present: "presenceHome" }],
  // ponytail: `switch`, not `speed` — a fan controller that exposes speed alone
  // keeps the still blades. Add a second attribute here if one turns up.
  fanOff: ["switch", { on: "fanOn" }],
  thermostatIdle: [
    "thermostatOperatingState",
    {
      heating: "thermostatHeat",
      "pending heat": "thermostatHeat",
      cooling: "thermostatCool",
      "pending cool": "thermostatCool",
    },
  ],
  // `windowShade`, not `windowBlind`, for both: a blind driver reports the
  // shade vocabulary too, and this way the two entries cannot drift apart.
  shadeOpen: ["windowShade", { "partially open": "shadeMid", closed: "shadeClosed" }],
  blindOpen: ["windowShade", { "partially open": "blindMid", closed: "blindClosed" }],
  garageDoorClosed: ["door", { open: "garageDoorOpen" }],
  doorClosed: ["door", { open: "doorOpen" }],
  valveClosed: ["valve", { open: "valveOpen" }],
  smokeClear: ["smoke", { detected: "smokeDetected" }],
  carbonMonoxideClear: ["carbonMonoxide", { detected: "carbonMonoxideDetected" }],
  soundQuiet: ["sound", { detected: "soundDetected" }],
  // `switch`, not `mute` or `status`: a speaker is only ever this glyph because
  // the user picked it in the Icon picker (no capability row draws it — see
  // BY_CAPABILITY), and `switch` is the one attribute the amp, the smart plug
  // driving it, and most Sonos/Chromecast drivers all agree on.
  speakerOff: ["switch", { on: "speakerOn" }],
  accelerationStill: ["acceleration", { active: "accelerationActive" }],
  shockStill: ["shock", { detected: "shockActive" }],
  tamperSecure: ["tamper", { detected: "tamperDetected" }],
  // No `batteryMid` entry: the 20/50/90 cutoffs are its Threshold Ladder now,
  // so the glyph and the ring colour are stated once and change together.
};

/** `undefined` for a device none of the capabilities above matched — a sensor
 *  that only relays a number (weather, pressure, energy). The generic circle
 *  said nothing the reading did not, and it crowded the reading to make room
 *  for itself. */
export function glyphFor(device: Device, override?: string): string | undefined {
  // An unrecognised name falls back to the automatic choice rather than to a
  // blank key: settings can be hand-edited, and a glyph we renamed later must
  // not silently erase itself.
  const picked = override && override in GLYPHS ? (override as GlyphName) : undefined;
  for (const [capability, name, attribute] of BY_CAPABILITY) {
    if (!device.capabilities.includes(capability)) continue;
    const base = picked ?? name;
    // A matched row with no glyph is an answer, not a miss: it stops the search
    // so a thermometer cannot fall through and draw the battery below it.
    if (!base) return undefined;
    // The Threshold Ladder belongs to the capability's own family, so it only
    // applies where the user hasn't picked a different one — a key overridden
    // to "Bulb" must not turn back into a battery bar at 15%.
    return GLYPHS[stateOf(device, base, base === name ? attribute : undefined)];
  }
  return picked ? GLYPHS[stateOf(device, picked, undefined)] : undefined;
}

/** The state variant of one family for one device: the enum map first, then a
 *  numeric Primary Attribute's **Threshold Ladder** — a number has no enum to
 *  key `VARIANTS` off, so its stages carry the glyph instead. */
function stateOf(device: Device, base: GlyphName, attribute: string | undefined): GlyphName {
  const variant = VARIANTS[base];
  const chosen = variant && variant[1][String(device.attributes[variant[0]])];
  const staged = attribute ? thresholdFor(attribute, device.attributes[attribute])?.glyph : undefined;
  return chosen ?? staged ?? base;
}

/** The attribute this device is *about* — see CONTEXT.md. `undefined` for a
 *  device with nothing worth resting a key on (a bare button), and for one no
 *  row matched at all. Derived, never stored: a key saves the attribute the
 *  user ended up with, not the fact that it came from here. */
export function primaryAttributeFor(device: Device): string | undefined {
  for (const [capability, , attribute] of BY_CAPABILITY) {
    if (device.capabilities.includes(capability)) return attribute;
  }
  return undefined;
}
