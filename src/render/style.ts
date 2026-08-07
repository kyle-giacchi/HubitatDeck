/**
 * What a given attribute looks like on a key: its unit, whether its reading is
 * a gauge, what colour its value implies, and what to print instead of the raw
 * hub string.
 *
 * One table so that adding an attribute is one entry rather than a branch in
 * `deviceIconState`, and so the property inspector and the renderer cannot
 * disagree about what a reading means.
 */

// Type-only, so this leaves no runtime edge back to `glyph.ts` — that module
// imports the ladder from here, and the pair must not become a real cycle.
import type { GlyphName } from "./glyph";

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
  /** Worth noticing, not worth alarm: a door left open, motion just now. Also
   *  the critical stage of every **Threshold Ladder**, by default. */
  warn: "#d6a145",
  /** The softer stage below `warn`: worth knowing, a step short of a chore.
   *  Yellow rather than a second amber, so a ladder that uses both reads as
   *  rising severity instead of as two shades of the same thing. */
  caution: "#d8c34a",
  /** Something is wrong: device missing, hub offline or refusing us, a battery
   *  about to strand a device. The only red — nothing else may use it. */
  error: "#d64545",
  /** The cold end of a temperature's **Text Tint** ramp. No longer a border
   *  colour at all: a wet sensor is a threshold (amber) and a cooling
   *  thermostat says so with its glyph, so this and `heat` now exist only as
   *  the two ends of that ramp. */
  info: "#4aa3d6",
  /** The hot end of the same ramp. Warm but not an error, so it cannot be red. */
  heat: "#e2703a",
} as const;

/** Not a colour: the marker an attribute returns to say "on, and nothing is the
 *  matter". `deviceIconState` swaps it for the user's **Default Accent** — see
 *  CONTEXT.md and ADR-0008.
 *
 *  A marker rather than returning the green directly, because returning a real
 *  colour is exactly the bug this replaced: it filled the colour slot, so the
 *  global accent setting found nothing to fill and never reached a contact
 *  sensor, a valve, a shade, or a healthy battery. Deliberately not a valid CSS
 *  colour, so a leak fails a test rather than drawing something plausible. */
export const RESTING_ACCENT = "resting";

/** Which scale a temperature reading is on. Only `temperature` cares; it is
 *  passed to every accent so a second temperature-shaped attribute (a setpoint)
 *  does not need a second mechanism. */
export type TemperatureUnit = "F" | "C";

/** One stage of a **Threshold Ladder**: the reading that enters it, which side
 *  of that reading counts, and what the stage changes.
 *
 *  The direction is explicit because the number alone cannot say it — a battery
 *  gets worse going down and a temperature alarm gets worse going up. Both are
 *  inclusive: `{ at: 20, direction: "below" }` includes 20 itself. */
export type Threshold = {
  at: number;
  direction: "below" | "above";
  /** Omitted for a stage that only swaps the glyph: a full battery is worth
   *  drawing differently and not worth colouring. Never `ACCENT.error` — red
   *  belongs to connection faults alone (ADR-0008). */
  color?: string;
  /** Swapped in place of the capability's resting glyph, so a stage's shape and
   *  its colour can only ever change at the same reading. */
  glyph?: GlyphName;
};

export type AttributeStyle = {
  /** Suffix for a numeric reading: "°", "%", "W". */
  unit?: string;
  /** Bounds that turn a reading into a 0-100 arc. `log` for ranges that span
   *  orders of magnitude, where a linear arc sits at zero for every real
   *  indoor value. */
  gauge?: { min: number; max: number; log?: true };
  /** Ring colour from the reading itself. `undefined` draws no ring — but note
   *  that it also leaves the slot open for the global **Default Accent**, so a
   *  binary state that means "inactive" must return `ACCENT.off` outright
   *  rather than nothing, or it ends up wearing the on-state colour. */
  accent?: (value: number | string, unit: TemperatureUnit) => string | undefined;
  /** Stages for a numeric reading, **most severe first** — first match wins, the
   *  same rule as `BY_CAPABILITY`. A matched stage's colour outranks `accent`;
   *  a matched stage without one falls back to it. */
  thresholds?: Threshold[];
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

/** The temperature scale, in °F. A Celsius reading is converted up to it rather
 *  than the scale being duplicated: there is nothing to tell 21°C from 21°F in
 *  the value alone, so the unit has to be supplied — see `temperatureUnitFrom`
 *  and the global override. */
const COLD_F = 32;
const ROOM_F = 70;
const HOT_F = 90;

/** The unit a hub event declared, or `undefined` when it declared none. Hubitat
 *  sends "°F"/"°C" on the event socket; the REST device list carries no unit at
 *  all, so this only ever narrows things once a device has reported. */
export function temperatureUnitFrom(reported: string | undefined): TemperatureUnit | undefined {
  const c = reported?.trim().toUpperCase().replace(/^°/, "");
  return c === "F" || c === "C" ? c : undefined;
}

export const ATTRIBUTE_STYLES: Record<string, AttributeStyle> = {
  // Numbers. Only the ones with bounds we can defend get an arc.
  // Cold is blue, room temperature is white, hot is orange — painted on the
  // number itself. No gauge: a weather reading has no full or empty, and the
  // arc only crowded the number that is the whole point of the key.
  temperature: {
    unit: "°",
    tintsText: true,
    accent: (v, unit) => {
      const raw = Number(v);
      if (Number.isNaN(raw)) return undefined;
      const f = unit === "C" ? raw * 1.8 + 32 : raw;
      return f <= ROOM_F
        ? mix(ACCENT.info, NEUTRAL, (f - COLD_F) / (ROOM_F - COLD_F))
        : mix(NEUTRAL, ACCENT.heat, (f - ROOM_F) / (HOT_F - ROOM_F));
    },
  },
  humidity: { unit: "%", gauge: PERCENT },
  battery: {
    unit: "%",
    gauge: PERCENT,
    // Amber, not red: a low battery is a chore, not a fault. Yellow one stage
    // earlier so the ladder reads as rising severity, and each stage carries the
    // glyph that used to live in `glyph.ts` — 20/50/90 are the same cutoffs, now
    // stated once so the shape and the colour cannot change at different
    // readings. 90 up is a shape alone: a full cell is not news.
    thresholds: [
      { at: 20, direction: "below", color: ACCENT.warn, glyph: "batteryLow" },
      { at: 50, direction: "below", color: ACCENT.caution, glyph: "batteryHalf" },
      { at: 90, direction: "above", glyph: "batteryFull" },
    ],
    // Anything the ladder did not colour: a healthy cell is a resting state.
    accent: () => RESTING_ACCENT,
  },
  level: { unit: "%", gauge: PERCENT },
  position: { unit: "%", gauge: PERCENT },
  tilt: { unit: "%", gauge: PERCENT },
  illuminance: { unit: "lx", gauge: { min: 1, max: 10000, log: true } },
  power: { unit: "W" },
  energy: { unit: "kWh" },
  voltage: { unit: "V" },

  // Binary states. Each rings only when it has something to say.
  switch: {
    labels: { on: "On", off: "Off" },
    accent: (v) => (v === "on" ? RESTING_ACCENT : ACCENT.off),
  },
  // Locked is the resting state and unlocked is the one worth seeing, so this
  // reads the same way `contact` does. It used to be inverted — unlocked rang
  // green — which coloured the notable state as the unremarkable one.
  lock: {
    labels: { locked: "Locked", unlocked: "Unlocked" },
    accent: (v) => (v === "locked" ? RESTING_ACCENT : ACCENT.warn),
  },
  // Closed is inactive, so it rings grey like a switch that is off — a window
  // the user shut is not a state worth an accent. Open is the notable one.
  contact: {
    labels: { open: "Open", closed: "Closed" },
    accent: (v) => (v === "open" ? ACCENT.warn : ACCENT.off),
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
            : RESTING_ACCENT,
  },
  // No accent at all: heating vs cooling is a *mode*, and colour is spent on
  // the resting/threshold distinction. The `thermostatHeat`/`thermostatCool`
  // glyphs already differ by an arrow and carry it alone — see ADR-0008.
  thermostatOperatingState: {
    labels: {
      idle: "Idle",
      heating: "Heating",
      cooling: "Cooling",
      "pending heat": "Heating",
      "pending cool": "Cooling",
      "fan only": "Fan",
    },
  },
  motion: {
    labels: { active: "Motion", inactive: "Clear" },
    // Resting is the normal case and by far the common one, so it rings the
    // same grey an off switch does — dim, not accented, and never the global
    // green: a deck-wide wall of "nothing is happening" in the accent colour is
    // what makes the one key that fired invisible.
    accent: (v) => (v === "active" ? ACCENT.warn : ACCENT.off),
  },
  // Amber, with the other thresholds. Water where it should not be is the whole
  // reason the sensor exists; blue read as a reading rather than as a problem.
  water: {
    labels: { wet: "Wet", dry: "Dry" },
    accent: (v) => (v === "wet" ? ACCENT.warn : ACCENT.off),
  },
  presence: {
    labels: { present: "Home", "not present": "Away" },
    accent: (v) => (v === "present" ? RESTING_ACCENT : ACCENT.off),
  },

  // Life safety. Amber, not red, however much a firing alarm wants it: red is
  // the one colour that means "this key cannot tell you anything" (see ACCENT
  // above), and a smoke key that goes red on a hub outage and red on a fire is
  // worse than one that never goes red at all. The glyph swaps and the reading
  // says "Smoke" — those carry it. "tested" is the monthly self-test, a device
  // saying it works rather than saying there is a fire, so it rings the same
  // amber but reads differently.
  smoke: {
    labels: { clear: "Clear", detected: "Smoke", tested: "Test" },
    accent: (v) => (v === "clear" ? ACCENT.off : ACCENT.warn),
  },
  carbonMonoxide: {
    labels: { clear: "Clear", detected: "CO", tested: "Test" },
    accent: (v) => (v === "clear" ? ACCENT.off : ACCENT.warn),
  },

  // Flags, not readings. Each rests silent for months at a time, so like
  // `motion` the resting state is grey and only the fired state accents.
  tamper: {
    labels: { clear: "Secure", detected: "Tamper" },
    accent: (v) => (v === "detected" ? ACCENT.warn : ACCENT.off),
  },
  shock: {
    labels: { clear: "Clear", detected: "Shock" },
    accent: (v) => (v === "detected" ? ACCENT.warn : ACCENT.off),
  },
  sound: {
    labels: { "not detected": "Quiet", detected: "Sound" },
    accent: (v) => (v === "detected" ? ACCENT.warn : ACCENT.off),
  },
  acceleration: {
    labels: { inactive: "Still", active: "Moving" },
    accent: (v) => (v === "active" ? ACCENT.warn : ACCENT.off),
  },

  // Actuators, so the same rule as windowShade: the state the user set rings
  // grey rather than alarming. A garage left open is the exception — that is
  // the whole reason the key exists.
  valve: {
    labels: { open: "Open", closed: "Closed" },
    accent: (v) => (v === "open" ? RESTING_ACCENT : ACCENT.off),
  },
  door: {
    labels: {
      open: "Open",
      closed: "Closed",
      opening: "Opening",
      closing: "Closing",
      unknown: "Unknown",
    },
    accent: (v) =>
      v === "closed" ? ACCENT.off : v === "unknown" ? undefined : ACCENT.warn,
  },
};

/** A blind reports the same open/closed vocabulary under its own name. */
ATTRIBUTE_STYLES.windowBlind = ATTRIBUTE_STYLES.windowShade;

/** The suffix printed after a reading.
 *
 *  Only `temperature` has anything to decide. `style` is the key's own override
 *  — `"deg"` for a bare degree, `"F"`/`"C"` to state a scale outright — and it
 *  changes *what the key prints*, never what scale the reading is read on. That
 *  scale is a global setting, because it is a fact about the hub; the suffix is
 *  a fact about one key, which is why a thermostat key saying "72°" can sit
 *  beside a weather key saying "72°F". */
export function unitFor(attribute: string, style?: string, unit?: TemperatureUnit): string {
  if (attribute !== "temperature") return ATTRIBUTE_STYLES[attribute]?.unit ?? "";
  if (style === "deg") return "°";
  if (style === "F" || style === "C") return `°${style}`;
  // Auto: the letter only when something actually declared a scale. The tint
  // ramp reads an undeclared reading as Fahrenheit (see `accentFor`) because it
  // has to pick something; printing an "F" nobody stated would be claiming to
  // know it.
  return `°${unit ?? ""}`;
}

export function labelFor(attribute: string, value: unknown): string | undefined {
  return ATTRIBUTE_STYLES[attribute]?.labels?.[String(value)];
}

/** Which appearance controls mean anything for this key.
 *
 *  One answer rather than a predicate per row, because they are all the same
 *  question — "would this control change the key?" — asked of the same device
 *  and attribute, and answering them apart is how the panel ends up offering a
 *  Gauge Ring switch for a key that has no arc. A control that cannot change
 *  its key reads as broken.
 *
 *  Kept in step with what `deviceIconState` actually draws. It cannot be
 *  *derived* from a render: that says what the key looks like at this reading,
 *  and every question here is about what it could look like at any reading —
 *  a motion sensor rings amber only while it is firing, and the Border row must
 *  not appear and disappear underneath the user. So this is hand-written, and
 *  a new signal in `deviceIconState` has to be added here too.
 *
 *  `undefined` device is the pre-selection panel: no arc and no reading to
 *  print yet, but the Border wording stays as it was rather than flickering. */
export function keyControls(
  device:
    | { attributes: Record<string, string | number | null>; capabilities: string[] }
    | undefined,
  attribute?: string,
): { accentByValue: boolean; gauge: boolean; numeric: boolean; temperature: boolean } {
  const temperature = attribute === "temperature";
  if (!device) return { accentByValue: true, gauge: false, numeric: true, temperature };

  const a = device.attributes;
  const style = attribute === undefined ? undefined : ATTRIBUTE_STYLES[attribute];
  const dimmer =
    device.capabilities.includes("SwitchLevel") && a.level !== undefined && a.level !== null;
  const positioned = a.position !== undefined && a.position !== null;
  const reading = attribute === undefined ? null : (a[attribute] ?? null);

  return {
    // Every key gets a Border on "Default" — a device with no signal at all
    // wears the Default Accent statically — so this is not "is there a colour",
    // it is only which of the two the select's default option should promise:
    // "Default (By value)" or plain "Default". Promising the first on a bare
    // button is a control that appears to do something and doesn't. `door` and
    // `valve` count: they write `state.color` too.
    accentByValue:
      typeof a.switch === "string" ||
      typeof a.lock === "string" ||
      typeof a.windowShade === "string" ||
      typeof a.windowBlind === "string" ||
      typeof a.door === "string" ||
      typeof a.valve === "string" ||
      dimmer ||
      positioned ||
      // A ladder counts on its own: an attribute could colour by stage alone,
      // with no `accent` behind it.
      style?.accent !== undefined ||
      style?.thresholds !== undefined,

    // An attribute with bounds, or a dimmer or shade whose arc
    // `deviceIconState` draws from `level`/`position` whatever attribute was
    // chosen — the three places it sets `state.level`.
    gauge: dimmer || positioned || style?.gauge !== undefined,

    // Whether the key prints a number rather than a word, which is all Decimals
    // and the unit suffix are for. The style table is the authority where it
    // has an entry (`contact` prints "Open" whatever a driver reports), and the
    // reading itself decides for the dozens of fields a weather driver invents.
    // Nothing read yet stays numeric: the attribute could still turn out to be
    // one, and hiding Decimals on a hunch is worse than offering it early.
    numeric: style?.labels ? false : reading === null || reading === "" || !Number.isNaN(Number(reading)),

    // Only temperature has a suffix worth arguing about — "%" and "W" are the
    // attribute's own and not the user's to override.
    temperature,
  };
}

/** `null` is a real reading: an attribute the hub declares but has never
 *  reported. It must not reach an accent, because `Number(null)` is `0` and a
 *  battery that has simply never checked in would ring bright red. */
export function accentFor(
  attribute: string,
  value: number | string | null | undefined,
  /** Fahrenheit unless something says otherwise: it is what Hubitat ships as
   *  and what every unlabelled reading was already being read as. */
  unit: TemperatureUnit = "F",
): string | undefined {
  if (value === null || value === undefined) return undefined;
  return thresholdFor(attribute, value)?.color ?? ATTRIBUTE_STYLES[attribute]?.accent?.(value, unit);
}

/** What the user has tuned, per attribute, positionally against the built-in
 *  ladder. Only `at` and `color` — the number of stages, their direction and
 *  their glyphs are ours, so a tuned ladder cannot end up with a full-battery
 *  glyph on its low stage. */
export type ThresholdTuning = Record<string, ({ at?: number; color?: string } | null)[]>;

let tuning: ThresholdTuning = {};

/** Applied by `hub.configure` from global settings. Module-level rather than
 *  threaded through `IconOptions`: `accentFor` is called from deep inside
 *  `deviceIconState`, and the render cache is keyed on the *resolved* state, so
 *  a colour that changes here still produces a fresh cache key. */
export function setThresholdTuning(next: ThresholdTuning | undefined): void {
  tuning = next ?? {};
}

/** An attribute's ladder with the user's tuning laid over it. */
export function ladderFor(attribute: string): Threshold[] | undefined {
  const base = ATTRIBUTE_STYLES[attribute]?.thresholds;
  const tuned = tuning[attribute];
  if (!base || !tuned) return base;
  // A stage the user never touched, and a stage past the end of the built-in
  // ladder, both fall back to ours — the stored tuning can outlive a release
  // that changes how many stages an attribute has.
  return base.map((stage, i) => ({
    ...stage,
    at: tuned[i]?.at ?? stage.at,
    color: tuned[i]?.color ?? stage.color,
  }));
}

/** The **Threshold Ladder** stage a reading is in, or `undefined` — past no
 *  stage, or not a number at all. `glyph.ts` reads the same ladder for the glyph
 *  a stage carries, which is what keeps a battery's shape and its ring colour
 *  changing at one reading rather than at two. */
export function thresholdFor(
  attribute: string,
  value: number | string | null | undefined,
): Threshold | undefined {
  // `Number(null)` and `Number("")` are both 0, which is past every "below"
  // stage: an attribute the hub declares but has never reported would ring the
  // most severe colour the ladder has.
  if (value === null || value === undefined || value === "") return undefined;
  const n = Number(value);
  if (Number.isNaN(n)) return undefined;
  return ladderFor(attribute)?.find((t) => (t.direction === "below" ? n <= t.at : n >= t.at));
}

/** Every attribute the Appearance section can offer, with the stages it can
 *  tune — the ones that carry a colour. A glyph-only stage (a full battery) has
 *  nothing to pick, and giving it a colour well would be offering to paint the
 *  one reading that is not news. */
export const TUNABLE_LADDERS: {
  attribute: string;
  unit: string;
  /** `index` is the stage's place in the *whole* ladder, which is what a saved
   *  tuning is indexed by — the filter below would otherwise renumber them. */
  stages: { index: number; at: number; direction: Threshold["direction"]; color: string }[];
}[] = Object.entries(ATTRIBUTE_STYLES)
  .filter(([, style]) => style.thresholds?.some((t) => t.color))
  .map(([attribute, style]) => ({
    attribute,
    unit: style.unit ?? "",
    stages: style
      .thresholds!.map((t, index) => ({ index, at: t.at, direction: t.direction, color: t.color }))
      .filter((t): t is { index: number; at: number; direction: Threshold["direction"]; color: string } =>
        Boolean(t.color),
      ),
  }));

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
