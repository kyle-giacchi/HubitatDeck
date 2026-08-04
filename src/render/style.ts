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
  on: "#3ddc84",
  off: "#d64545",
  /** Worth noticing, not worth alarm: a door left open, motion just now. */
  warn: "#d6a145",
  /** Genuinely bad: a battery about to die. */
  alert: "#d64545",
  /** Notable but not a fault, e.g. a wet leak sensor. */
  info: "#4aa3d6",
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
  /** Raw hub value → what the key prints. */
  labels?: Record<string, string>;
};

const PERCENT = { min: 0, max: 100 } as const;

export const ATTRIBUTE_STYLES: Record<string, AttributeStyle> = {
  // Numbers. Only the ones with bounds we can defend get an arc.
  temperature: { unit: "°" },
  humidity: { unit: "%", gauge: PERCENT },
  battery: {
    unit: "%",
    gauge: PERCENT,
    // The one reading where the colour is the whole point.
    accent: (v) => (Number(v) < 20 ? ACCENT.alert : Number(v) < 50 ? ACCENT.warn : ACCENT.on),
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
  // A shade is an actuator, not a sensor, so closed rings red the way a switch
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
  // what makes heating red and cooling blue. Idle rings nothing: a thermostat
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
        ? ACCENT.off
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
