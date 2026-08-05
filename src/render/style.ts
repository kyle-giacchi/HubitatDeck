/**
 * What a given attribute looks like on a key: its unit, whether its reading is
 * a gauge, what colour its value implies, and what to print instead of the raw
 * hub string.
 *
 * One table so that adding an attribute is one entry rather than a branch in
 * `deviceIconState`, and so the property inspector and the renderer cannot
 * disagree about what a reading means.
 */

/** The ring palette. Here rather than in `icon.ts` so there is one set of
 *  values and one import direction: `icon.ts` reads this, never the reverse. */
export const ACCENT = {
  /** On / active. The only green. */
  on: "#3ddc84",
  /** Off / inactive. Grey, not red: a light the user turned off is not a fault,
   *  and a deck of red keys trains you to ignore the one that means something.
   *  Light enough to stay legible as a glyph fill on the dark face, not only as
   *  a ring — an off key should read as dim, not as empty. */
  off: "#8a8a8a",
  /** Worth noticing, not worth alarm: a door left open, motion just now. */
  warn: "#d6a145",
  /** Something is wrong: device missing, hub offline or refusing us, a battery
   *  about to strand a device. The only red — nothing else may use it. */
  error: "#d64545",
  /** Notable but not a fault, e.g. a wet leak sensor, a thermostat cooling. */
  info: "#4aa3d6",
  /** Heat. Warm but not an error, so it cannot be red. */
  heat: "#e2703a",
} as const;

export type AttributeStyle = {
  /** Suffix for a numeric reading: "°", "%", "W". */
  unit?: string;
  /** Bounds that turn a reading into a 0-100 arc. `log` for ranges that span
   *  orders of magnitude, where a linear arc sits at zero for every real
   *  indoor value. */
  gauge?: { min: number; max: number; log?: true };
  /** Ring colour from the reading itself. `undefined` draws no ring — a
   *  resting sensor should not look like a state. */
  accent?: (value: number | string) => string | undefined;
  /** Paint the printed reading with `accent` instead of the ring. For an
   *  attribute whose number *is* the key: a weather key is a coloured number,
   *  not a ringed one, and a ring around it says "state" when there is none. */
  tintsText?: true;
  /** Raw hub value → what the key prints. */
  labels?: Record<string, string>;
};

const PERCENT = { min: 0, max: 100 } as const;

/** Neutral: the reading is a number, not a state. Plain white, the colour the
 *  key prints in when nothing has anything to say about it. */
const NEUTRAL = "#ffffff";

/** Two hex colours mixed, `t` 0 → `a`, 1 → `b`. Clamped, so a caller can hand
 *  it a raw fraction off either end of its scale. */
function mix(a: string, b: string, t: number): string {
  const at = Math.min(Math.max(t, 0), 1);
  const channel = (i: number) => {
    const from = parseInt(a.slice(1 + i * 2, 3 + i * 2), 16);
    const to = parseInt(b.slice(1 + i * 2, 3 + i * 2), 16);
    return Math.round(from + (to - from) * at)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

/** The temperature scale, in °F. ponytail: Fahrenheit only — a hub set to
 *  Celsius reads every room as freezing. There is no way to tell 21°C from
 *  21°F from the value alone; if it matters, this becomes a setting. */
const COLD_F = 32;
const ROOM_F = 70;
const HOT_F = 90;

export const ATTRIBUTE_STYLES: Record<string, AttributeStyle> = {
  // Numbers. Only the ones with bounds we can defend get an arc.
  // Cold is blue, room temperature is white, hot is orange — painted on the
  // number itself. No gauge: a weather reading has no full or empty, and the
  // arc only crowded the number that is the whole point of the key.
  temperature: {
    unit: "°",
    tintsText: true,
    accent: (v) => {
      const f = Number(v);
      if (Number.isNaN(f)) return undefined;
      return f <= ROOM_F
        ? mix(ACCENT.info, NEUTRAL, (f - COLD_F) / (ROOM_F - COLD_F))
        : mix(NEUTRAL, ACCENT.heat, (f - ROOM_F) / (HOT_F - ROOM_F));
    },
  },
  humidity: { unit: "%", gauge: PERCENT },
  battery: {
    unit: "%",
    gauge: PERCENT,
    // Amber, not red: a low battery is a chore, not a fault. The key prints the
    // number, so 5% and 45% do not need two different colours to be told apart.
    accent: (v) => (Number(v) < 50 ? ACCENT.warn : ACCENT.on),
  },
  level: { unit: "%", gauge: PERCENT },
  position: { unit: "%", gauge: PERCENT },
  tilt: { unit: "%", gauge: PERCENT },
  illuminance: { unit: "lx", gauge: { min: 1, max: 10000, log: true } },
  power: { unit: "W" },
  energy: { unit: "kWh" },
  voltage: { unit: "V" },

  // Binary states. Each rings only when it has something to say.
  switch: { labels: { on: "On", off: "Off" }, accent: (v) => (v === "on" ? ACCENT.on : ACCENT.off) },
  lock: {
    labels: { locked: "Locked", unlocked: "Unlocked" },
    accent: (v) => (v === "locked" ? ACCENT.off : ACCENT.on),
  },
  contact: {
    labels: { open: "Open", closed: "Closed" },
    accent: (v) => (v === "open" ? ACCENT.warn : ACCENT.on),
  },
  // A shade is an actuator, not a sensor, so closed rings grey the way a switch
  // does — it is a state the user set, not an alarm. Mid-travel rings amber
  // because the reading is about to be wrong.
  windowShade: {
    labels: {
      open: "Open",
      closed: "Closed",
      "partially open": "Part Open",
      opening: "Opening",
      closing: "Closing",
    },
    accent: (v) =>
      v === "opening" || v === "closing"
        ? ACCENT.warn
        : v === "closed"
          ? ACCENT.off
          : v === "unknown"
            ? undefined
            : ACCENT.on,
  },
  // Three states, not two, and the glyph can only carry the shape — the ring is
  // what makes heating orange and cooling blue. Idle rings nothing: a thermostat
  // spends most of its life there and it is not a state worth a colour.
  thermostatOperatingState: {
    labels: {
      idle: "Idle",
      heating: "Heating",
      cooling: "Cooling",
      "pending heat": "Heating",
      "pending cool": "Cooling",
      "fan only": "Fan",
    },
    accent: (v) =>
      String(v).endsWith("heat") || v === "heating"
        ? ACCENT.heat
        : String(v).endsWith("cool") || v === "cooling"
          ? ACCENT.info
          : undefined,
  },
  motion: {
    labels: { active: "Motion", inactive: "Clear" },
    // Resting is the normal case and by far the common one: a deck-wide wall of
    // green "nothing is happening" is noise, so only motion rings.
    accent: (v) => (v === "active" ? ACCENT.warn : undefined),
  },
  water: {
    labels: { wet: "Wet", dry: "Dry" },
    accent: (v) => (v === "wet" ? ACCENT.info : undefined),
  },
  presence: {
    labels: { present: "Home", "not present": "Away" },
    accent: (v) => (v === "present" ? ACCENT.on : ACCENT.off),
  },
};

/** A blind reports the same open/closed vocabulary under its own name. */
ATTRIBUTE_STYLES.windowBlind = ATTRIBUTE_STYLES.windowShade;

export function unitFor(attribute: string): string {
  return ATTRIBUTE_STYLES[attribute]?.unit ?? "";
}

export function labelFor(attribute: string, value: unknown): string | undefined {
  return ATTRIBUTE_STYLES[attribute]?.labels?.[String(value)];
}

/** Whether this device (with this Device Status attribute, if any) can ever
 *  produce an automatic ring colour — the same signals `deviceIconState`
 *  checks: switch, lock, a shade, a leveled dimmer, or an attribute this table
 *  recognises. A device with none of these (a bare button) has nothing for
 *  "Default (By value)" to key off, so the property inspector offers plain
 *  "Default" instead. */
export function hasAccentSignal(
  device: { attributes: Record<string, string | number | null>; capabilities: string[] },
  attribute?: string,
): boolean {
  const a = device.attributes;
  return (
    typeof a.switch === "string" ||
    typeof a.lock === "string" ||
    typeof a.windowShade === "string" ||
    typeof a.windowBlind === "string" ||
    (device.capabilities.includes("SwitchLevel") && a.level !== undefined && a.level !== null) ||
    (a.position !== undefined && a.position !== null) ||
    (attribute !== undefined && ATTRIBUTE_STYLES[attribute]?.accent !== undefined)
  );
}

/** `null` is a real reading: an attribute the hub declares but has never
 *  reported. It must not reach an accent, because `Number(null)` is `0` and a
 *  battery that has simply never checked in would ring bright red. */
export function accentFor(
  attribute: string,
  value: number | string | null | undefined,
): string | undefined {
  if (value === null || value === undefined) return undefined;
  return ATTRIBUTE_STYLES[attribute]?.accent?.(value);
}

/** A reading as a 0-100 arc fraction, or `undefined` when this attribute has no
 *  bounds. Clamped: the hub reports a battery over 100 often enough, and an arc
 *  past full circle wraps back to looking empty. */
export function gaugeFor(attribute: string, value: number | undefined): number | undefined {
  const gauge = ATTRIBUTE_STYLES[attribute]?.gauge;
  if (gauge === undefined || value === undefined || Number.isNaN(value)) return undefined;

  const clamped = Math.min(Math.max(value, gauge.min), gauge.max);
  const fraction = gauge.log
    ? Math.log(clamped / gauge.min) / Math.log(gauge.max / gauge.min)
    : (clamped - gauge.min) / (gauge.max - gauge.min);
  return Math.round(fraction * 100);
}
