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
  // A running figure. The obvious "dot with arcs fanning out above it" is the
  // wifi icon, not a motion icon, and reads as wifi on a key.
  motion:
    "M14 2.2a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4zM14.2 7.6L12 13.6 10 12.8 12.2 6.8zM11.8 12.5L14.4 15.5 12.8 16.9 10.2 13.9zM14.7 16.2v4.3h-2.2v-4.3zM11.8 14L8.4 17.2 6.8 15.6 10.2 12.4zM8.6 17L6.6 20.4 4.7 19.2 6.7 15.8zM13.5 7.6L17.1 9.7 16.1 11.5 12.5 9.3zM17.6 10.3L18.4 13.3 16.4 13.9 15.6 10.9zM13.5 9.3L10.1 11.3 9.1 9.5 12.5 7.5z",
  water: "M12 3s6 6.5 6 10.5A6 6 0 0 1 6 13.5C6 9.5 12 3 12 3z",
  presence: "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21a8 8 0 0 1 16 0z",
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

/** Never `undefined`: a key with no recognised capability still gets a mark,
 *  because a bare number is what this whole table exists to fix. */
export function glyphFor(device: Device): string {
  for (const [capability, name] of BY_CAPABILITY) {
    if (device.capabilities.includes(capability)) return GLYPHS[name];
  }
  return GLYPHS.sensor;
}

/** An explicit override, resolved through the table so that a hand-edited
 *  settings file can only ever name a path we wrote. */
export function glyphByName(name: string | undefined): string | undefined {
  return name && name in GLYPHS ? GLYPHS[name as GlyphName] : undefined;
}
