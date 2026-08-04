import type { Device } from "../hubitat/types";

/**
 * Built-in key glyphs, as SVG path data on a 24x24 box.
 *
 * Not files: `icon.ts` builds its SVG as a string with no DOM and no asset
 * loading, and a path here costs nothing at runtime and nothing to ship.
 */
export const GLYPHS = {
  bulb: "M12 3a6 6 0 0 1 3 11.2V17H9v-2.8A6 6 0 0 1 12 3zM9 19h6v2H9z",
  plug: "M9 2v6H7v3a5 5 0 0 0 4 4.9V22h2v-6.1A5 5 0 0 0 17 11V8h-2V2h-2v6h-2V2z",
  lock: "M6 10h12v11H6zM9 10V7a3 3 0 0 1 6 0v3h-2V7a1 1 0 0 0-2 0v3z",
  contact: "M6 3h12v18H6zm9 8a1 1 0 1 0 0 2 1 1 0 0 0 0-2z",
  // A person standing still — the resting state of a motion sensor. The obvious
  // "dot with arcs fanning out above it" is the wifi icon, not a motion icon,
  // and reads as wifi on a key.
  motion:
    "M12 1.8a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2zM10.1 8h3.8v7h-3.8zM7.9 8.4h1.7v6.4H7.9zM14.4 8.4h1.7v6.4h-1.7zM10.1 15h1.6v7.2h-1.6zM12.3 15h1.6v7.2h-1.6z",
  /** The same person running, seen from the side: torso leaning into the
   *  stride, both arms and both legs bent at the joint. Straight limbs
   *  fanned out from a front-on figure read as a starfish, not as running. */
  motionActive:
    "M14.6 1.1a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6zM12.4 5.2L15.4 6.2 13.5 13.4 10.9 12.7zM13.91 7.89L14.89 6.51 17.69 8.51 16.71 9.89zM17.94 9.62L16.46 8.78 18.06 5.98 19.54 6.82zM12.09 6.72L13.11 8.08 9.91 10.48 8.89 9.12zM8.59 10.07L10.21 9.53 11.41 13.13 9.79 13.67zM12.24 13.49L13.36 11.71 17.16 14.11 16.04 15.89zM15.65 15.3L17.55 14.7 18.95 19.1 17.05 19.7zM16.8 19.4h3.4v1.9h-3.4zM10.99 12.13L12.61 13.47 9.81 16.87 8.19 15.53zM8.21 15.67L9.79 16.73 7.39 20.33 5.81 19.27zM4.6 19.5h3.2v1.9H4.6z",
  water: "M12 3s6 6.5 6 10.5A6 6 0 0 1 6 13.5C6 9.5 12 3 12 3z",
  // Hollow house: the walls clockwise, the interior counter-clockwise so the
  // winding subtracts it. Empty is the away state — nobody home.
  presence: "M12 2.5L21 10.5V21H3V10.5zM12 5.6L5.2 11.6V18.8H18.8V11.6z",
  /** The same house with someone inside it. */
  presenceHome:
    "M12 2.5L21 10.5V21H3V10.5zM12 5.6L5.2 11.6V18.8H18.8V11.6zM12 7.7a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8zM12 12.1c2.5 0 4.2 1.7 4.2 4.1V18H7.8v-1.8c0-2.4 1.7-4.1 4.2-4.1z",
  thermostat: "M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0zM11 5a1 1 0 0 1 2 0v6h-2z",
  fan: "M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM12 3c3 0 4 2 4 3.5S14 9 12 10.5C12 7 11 3 12 3zM21 12c0 3-2 4-3.5 4S15 14 13.5 12.5C17 12.5 21 11 21 12zM12 21c-3 0-4-2-4-3.5S10 15 12 13.5C12 17 13 21 12 21zM3 12c0-3 2-4 3.5-4S9 10 10.5 11.5C7 11.5 3 13 3 12z",
  /** Slats and a tilt cord — a venetian blind. */
  blind: "M3 3h18v2H3zM4 6h16v3H4zM4 10h16v3H4zM4 14h16v3H4zM11 18h2v3h-2z",
  /** A framed window with the fabric drawn part-way down, and its pull. The
   *  slat stack alone reads as a list icon; the frame is what makes it a
   *  window. */
  shade: "M3 3h18v18H3zM5 5v14h14V5zM5 5h14v8H5zM11.5 13h1v3.5h-1zM10.8 16h2.4v1.6h-2.4z",
  // Shell, then the window as a reversed (hole) subpath, then the charge bar
  // inside it. Drawing the window in the same direction as the shell made it
  // a solid brick: same winding unions, it does not subtract.
  battery: "M4 8h14v8H4zM6 10v4h10v-4zM6 10h5v4H6zM18 10h3v4h-3z",
  sensor:
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm0 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6z",
} as const;

export type GlyphName = keyof typeof GLYPHS;

/** In table order, for the property inspector's option list. */
export const GLYPH_NAMES = Object.keys(GLYPHS) as GlyphName[];

/**
 * Capability → glyph, **first match wins**.
 *
 * The order is the whole correctness story. A dimmer bulb reports `Switch` as
 * well as `SwitchLevel`, and a battery deadbolt reports `Battery` as well as
 * `Lock`; in both cases the less specific capability must lose. Reordering this
 * array is a behaviour change, not a tidy-up.
 */
const BY_CAPABILITY: Array<[string, GlyphName]> = [
  ["Lock", "lock"],
  // Above the bulbs: shade drivers routinely implement SwitchLevel to drive
  // position, and a blind reports WindowShade as well as WindowBlind.
  ["WindowBlind", "blind"],
  ["WindowShade", "shade"],
  ["ColorControl", "bulb"],
  ["ColorTemperature", "bulb"],
  ["SwitchLevel", "bulb"],
  ["FanControl", "fan"],
  ["Thermostat", "thermostat"],
  ["ContactSensor", "contact"],
  ["MotionSensor", "motion"],
  ["WaterSensor", "water"],
  ["PresenceSensor", "presence"],
  ["Switch", "plug"],
  ["Battery", "battery"],
];

/**
 * Glyphs with a second, active form: `[attribute, active value, glyph]`.
 *
 * Keyed by the resting glyph the capability table already chose, so the swap
 * can only ever happen for a device that earned that glyph — a thermostat that
 * happens to report `presence` does not turn into a house.
 */
const WHEN_ACTIVE: Partial<Record<GlyphName, [string, string, GlyphName]>> = {
  motion: ["motion", "active", "motionActive"],
  presence: ["presence", "present", "presenceHome"],
};

/** Never `undefined`: a key with no recognised capability still gets a mark,
 *  because a bare number is what this whole table exists to fix. */
export function glyphFor(device: Device): string {
  for (const [capability, name] of BY_CAPABILITY) {
    if (!device.capabilities.includes(capability)) continue;
    const active = WHEN_ACTIVE[name];
    if (active && device.attributes[active[0]] === active[1]) return GLYPHS[active[2]];
    return GLYPHS[name];
  }
  return GLYPHS.sensor;
}

/** An explicit override, resolved through the table so that a hand-edited
 *  settings file can only ever name a path we wrote. */
export function glyphByName(name: string | undefined): string | undefined {
  return name && name in GLYPHS ? GLYPHS[name as GlyphName] : undefined;
}
