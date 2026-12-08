import type { ConnectionStatus, Device } from "../hubitat/types";
import {
  accentFor,
  ACCENT,
  ATTRIBUTE_STYLES,
  gaugeFor,
  labelFor,
  RESTING_ACCENT,
  unitFor,
  type TemperatureUnit,
} from "./style";
import { glyphFor, primaryAttributeFor } from "./glyph";

const SIZE = 144;
const CENTRE = SIZE / 2;
/** 52, not 60: at 60 the arc's outer edge lands on the state ring's inner edge
 *  and the two read as one thick smudge. */
const ARC_RADIUS = 52;
const ARC_CIRCUMFERENCE = 2 * Math.PI * ARC_RADIUS;

/** Point size for the centre reading when nothing asks for another. As tall as
 *  "72°" can be and still clear the bottom title strip — the number is the
 *  point of the key, and at half this it read as a footnote. The property
 *  inspectors expose it, so this and their `default` must agree. */
export const TEXT_SIZE_DEFAULT = 60;
/** What the inspector's slider allows, and what a hand-edited settings file is
 *  held to. */
export const TEXT_SIZE_RANGE = { min: 16, max: 72 } as const;

const COLORS = {
  on: ACCENT.on,
  off: ACCENT.off,
  /** The working key face. State lives in the ring and the glyph, not the fill:
   *  a deck-wide wall of saturated green is unreadable, and a solid fill fights
   *  a custom icon. */
  face: "#1c1c1c",
  idle: "#3a3a3a",
  /** A fault floods the whole face instead of ringing it. This is the one place
   *  a key abandons the dark-face language, and that is the point — a hub you
   *  cannot reach should be visible across the room, not something you find by
   *  reading rings. The badge says which fault; the colour says only "broken". */
  error: ACCENT.error,
  text: "#ffffff",
} as const;

export type IconState = {
  kind: "unconfigured" | "unauthorized" | "offline" | "missing" | "ok";
  on?: boolean;
  /** 0-100. Draws a progress arc when present. */
  level?: number;
  /** CSS colour for that arc. Absent means it takes the **Border**'s — the two
   *  say different things about the same device, and reading as one object is
   *  the point. Only ever set from an explicit override. */
  levelColor?: string;
  /** CSS colour for the key background, overriding on/off. */
  color?: string;
  /** Centre text, e.g. a sensor reading. */
  text?: string;
  /** CSS colour for that text. White when absent. A reading that is the whole
   *  key — a temperature — carries its colour here rather than in the ring. */
  textColor?: string;
  /** Point size for that text, before the shrink-to-fit for long strings. */
  textSize?: number;
  /** Caption along the bottom, e.g. the device's name. Only ever set when the
   *  key has no title of its own — Stream Deck draws that in the same strip. */
  name?: string;
  /** Whether the border ring is forced on/off rather than following whether
   *  there's a colour to show. `undefined` is "Active On" — draw it only when
   *  `accent()` has something to say. */
  border?: "always" | "off";
  /** Base64 data URI of a user-supplied icon. */
  customIcon?: string;
  /** SVG path data for a built-in glyph, on a 24x24 box. Drawn only when no
   *  customIcon is set: the user's own icon is a choice, this is a guess. */
  glyph?: string;
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Hubitat reports hue and saturation on a 0-100 scale, not 0-360 / 0-1.
 *
 *  Lightness floors at 22% rather than running to 0: this colour now fills the
 *  glyph as well as the ring, and a bulb dimmed to 2% used to compute to
 *  near-black — an invisible icon on a dark face, i.e. a blank key. A dim bulb
 *  still reads as dim across 22-57%, it just cannot vanish. */
export function hsvToCss(hue: number, saturation: number, level: number): string {
  const degrees = Math.round((hue / 100) * 360);
  const lightness = Math.round(22 + (level / 100) * 35);
  return `hsl(${degrees}, ${Math.round(saturation)}%, ${lightness}%)`;
}

/** `#rrggbb` -> Hubitat's 0-100 hue/saturation/level, or undefined for anything
 *  that is not a six-digit hex colour.
 *
 *  Deliberately *not* the inverse of `hsvToCss`: that one floors lightness at
 *  22% so a dim bulb stays visible on a key, which is a drawing decision. Baked
 *  into a value sent to the hub it would be a lie — a bulb asked for black
 *  would come back on at 22%. */
export function hexToHsv(
  hex: string,
): { hue: number; saturation: number; level: number } | undefined {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return undefined;

  const [r, g, b] = [0, 2, 4].map((at) => parseInt(match[1].slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);

  let degrees = 0;
  if (span !== 0) {
    if (max === r) degrees = 60 * (((g - b) / span) % 6);
    else if (max === g) degrees = 60 * ((b - r) / span + 2);
    else degrees = 60 * ((r - g) / span + 4);
  }

  const saturation = max === 0 ? 0 : span / max;
  return {
    // Hue is meaningless with no saturation, and rounding noise there would
    // make the same white produce different values on different keys.
    hue: saturation === 0 ? 0 : Math.round((((degrees % 360) + 360) % 360) / 3.6),
    saturation: Math.round(saturation * 100),
    level: Math.round(max * 100),
  };
}

/** The other direction, for seeding the panel's colour picker from what a bulb
 *  is currently showing. Same reason as `hexToHsv` for not going through
 *  `hsvToCss`: the swatch has to match the bulb, not the key. */
export function hsvToHex(hue: number, saturation: number, level: number): string {
  const h = (Math.min(Math.max(hue, 0), 100) / 100) * 6;
  const s = Math.min(Math.max(saturation, 0), 100) / 100;
  const v = Math.min(Math.max(level, 0), 100) / 100;

  const sector = Math.floor(h) % 6;
  const offset = h - Math.floor(h);
  const [p, q, t] = [v * (1 - s), v * (1 - s * offset), v * (1 - s * (1 - offset))];
  const rgb = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q],
  ][sector];

  return `#${rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Approximate blackbody colour, clamped to the range bulbs actually support. */
export function kelvinToCss(kelvin: number): string {
  const k = Math.min(Math.max(kelvin, 2000), 6500);
  const t = (k - 2000) / 4500;
  const r = Math.round(255 - 40 * t);
  const g = Math.round(180 + 55 * t);
  const b = Math.round(110 + 145 * t);
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function background(state: IconState): string {
  switch (state.kind) {
    case "ok":
      return COLORS.face;
    case "offline":
    case "unauthorized":
    case "missing":
      return COLORS.error;
    default:
      // "unconfigured" — nothing is broken, the key is just new.
      return COLORS.idle;
  }
}

/** The state colour, as an inset ring rather than the whole key face. A bulb's
 *  own colour still wins, so a colour key reads as that colour. `undefined`
 *  means draw no ring: a read-only sensor has neither switch nor lock, so it
 *  has nothing to signal, and a grey ring on a dark face is just noise. */
function accent(state: IconState): string | undefined {
  // A fault has already flooded the face; a red ring on a red key is nothing.
  if (state.kind !== "ok") return undefined;
  if (state.color) return escapeXml(state.color);
  if (state.on === undefined) return undefined;
  return state.on ? COLORS.on : COLORS.off;
}

/** Top of the key, not the bottom: `manifest.json` sets `TitleAlignment: bottom`
 *  on all three actions, so the bottom strip belongs to whatever title the user
 *  types. A badge drawn there stacks underneath it. */
function badge(kind: IconState["kind"]): string {
  const label = { unconfigured: "SETUP", unauthorized: "AUTH", missing: "?", offline: "", ok: "" }[kind];
  if (!label) return "";
  return `<text x="${CENTRE}" y="30" font-family="sans-serif" font-size="20" font-weight="600" fill="${COLORS.text}" text-anchor="middle">${escapeXml(label)}</text>`;
}

/** An unchanged key state must not re-render or re-transmit. Keyed by
 *  JSON.stringify, which walks every own-enumerable field of IconState, so a
 *  field added to the type without a matching test is still included.
 *
 *  Bounded: the key space is open-ended now that a sensor's free-form reading
 *  is part of the key, so a plugin left running for weeks would otherwise grow
 *  a new ~1-2 KB entry per distinct reading (two copies of the user's icon,
 *  when a custom one is set). Map iterates in insertion order, so evicting the
 *  first key is LRU as long as a hit reinserts. */
export const RENDER_CACHE_MAX = 500;
const cache = new Map<string, string>();

/** Exposed for the eviction test; nothing in the plugin reads it. */
export function renderCacheSize(): number {
  return cache.size;
}

export function renderIcon(state: IconState): string {
  const key = JSON.stringify(state);
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key); // reinsert so an actively-used key is not the one evicted
    cache.set(key, hit);
    return hit;
  }

  const rendered = draw(state);
  if (cache.size >= RENDER_CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, rendered);
  return rendered;
}

/** The point size the reading is drawn at: the requested size, shrunk to fit
 *  when the string is long. A fixed size ran off the key at anything past ~7
 *  characters, which "Unlocked" and any reading with a unit both are;
 *  sans-serif averages ~0.6em per glyph, so ~130px of usable width fits
 *  220/length. */
function textSize(state: IconState): number {
  if (!state.text) return 0;
  // Floored the same way the name line is: past ~30 characters the fit shrinks
  // to single digits, and an unreadable reading is worse than a clipped one.
  return Math.max(
    16,
    Math.min(state.textSize ?? TEXT_SIZE_DEFAULT, Math.round(220 / state.text.length)),
  );
}

function draw(state: IconState): string {
  const parts: string[] = [
    `<rect width="${SIZE}" height="${SIZE}" rx="18" fill="${background(state)}"/>`,
  ];

  const ring = accent(state);
  // "Active On" (the default, `border` undefined) draws only when there's a
  // colour; "Off" never draws; "Always On" draws even with none, falling back
  // to the off-grey since there's no state colour to fall back to instead.
  const showBorder =
    state.kind === "ok" &&
    (state.border === "off" ? false : state.border === "always" ? true : Boolean(ring));
  if (showBorder) {
    parts.push(
      `<rect x="4" y="4" width="${SIZE - 8}" height="${SIZE - 8}" rx="14" fill="none" stroke="${ring ?? COLORS.off}" stroke-width="8"/>`,
    );
  }

  // Sized first: the icon has to know how much room the reading is taking.
  const fontSize = textSize(state);
  // A reading sharing the key with an icon sits at the bottom of the drawable
  // area rather than the middle, so the icon keeps the centre. 112 is the last
  // baseline that clears the title strip.
  const baseline = state.customIcon || state.glyph ? 112 : CENTRE + 12;

  if (state.customIcon || state.glyph) {
    // Both centred, the icon above the reading. It shrinks as the reading
    // grows, so a 60px number never lands on top of it.
    const room = baseline - fontSize - 16;
    const size = state.text ? Math.min(60, Math.max(24, Math.round(room))) : 80;
    const x = (SIZE - size) / 2;
    const y = state.text ? 14 : x;
    parts.push(
      state.customIcon
        ? `<image x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet" href="${escapeXml(state.customIcon)}"/>`
        : // Path data only ever comes from our own table (glyphByName rejects
          // anything else), so this is the one drawn value that is not escaped.
          // The glyph carries the state colour too, not just the ring: the icon
          // is what the eye lands on first, and a green bulb reads as on before
          // you have registered there is a border at all. White when the device
          // has no state to report (a sensor) or the face is already a fault.
          `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="${ring ?? COLORS.text}"><path d="${state.glyph}"/></g>`,
    );
  }

  if (typeof state.level === "number") {
    const fraction = Math.min(Math.max(state.level, 0), 100) / 100;
    const filled = ARC_CIRCUMFERENCE * fraction;
    parts.push(
      `<circle cx="${CENTRE}" cy="${CENTRE}" r="${ARC_RADIUS}" fill="none" stroke="rgba(0,0,0,0.35)" stroke-width="8"/>`,
      // The Border's colour unless the user overrode it, so a temperature arc
      // reads cold or hot rather than just full or empty. White when there is
      // no state colour either, which is every plain stat — a number is not a
      // state.
      `<circle cx="${CENTRE}" cy="${CENTRE}" r="${ARC_RADIUS}" fill="none" stroke="${state.levelColor ? escapeXml(state.levelColor) : (ring ?? COLORS.text)}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${filled.toFixed(2)} ${ARC_CIRCUMFERENCE.toFixed(2)}" transform="rotate(-90 ${CENTRE} ${CENTRE})"/>`,
    );
  }

  if (state.text) {
    // A fault has flooded the face red; a tinted reading on it is unreadable.
    const fill = state.kind === "ok" && state.textColor ? escapeXml(state.textColor) : COLORS.text;
    parts.push(
      `<text x="${CENTRE}" y="${baseline}" font-family="sans-serif" font-size="${fontSize}" font-weight="600" fill="${fill}" text-anchor="middle">${escapeXml(state.text)}</text>`,
    );
  }

  if (state.name) {
    // Same ~0.6em-per-glyph estimate as the reading, against the full key width,
    // and floored: past ~20 characters a name is unreadable at any size, so it
    // gets clipped by the fixed 11px rather than shrunk into a grey smear.
    const fontSize = Math.max(11, Math.min(18, Math.round(226 / state.name.length)));
    parts.push(
      `<text x="${CENTRE}" y="138" font-family="sans-serif" font-size="${fontSize}" fill="${COLORS.text}" text-anchor="middle">${escapeXml(state.name)}</text>`,
    );
  }

  if (state.kind === "offline") {
    parts.push(
      // White, not grey: the face underneath is now red, not near-black.
      `<line x1="24" y1="24" x2="120" y2="120" stroke="${COLORS.text}" stroke-width="6" stroke-linecap="round"/>`,
    );
  }

  parts.push(badge(state.kind));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${parts.join("")}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/** "MOTION" across a key the motion glyph is already on says it twice, so on
 *  Automatic a state word stands down — only when there *is* a glyph to carry
 *  the state, or the key would just be blank. */
function showsText(textStyle: string | undefined, stateWord: boolean, glyph: boolean): boolean {
  return textStyle !== "off" && (textStyle === "on" || !stateWord || !glyph);
}

function num(value: string | number | null | undefined): number | undefined {
  const n = Number(value);
  return value === null || value === undefined || Number.isNaN(n) ? undefined : n;
}

/** What a hub that can't answer looks like on a key, or `undefined` when it
 *  can. Every key state starts here — including Hub Control, which has no
 *  device to pass to `deviceIconState` but must fail identically. Order
 *  matters: "not set up" outranks "bad token" outranks "unreachable". */
export function statusIconState(
  status: ConnectionStatus,
  customIcon?: string,
): IconState | undefined {
  if (status === "unconfigured" || status === "unauthorized" || status === "offline") {
    return { kind: status, customIcon };
  }
  return undefined;
}

/** Everything a key's settings can say about how it should be drawn. Named so
 *  the actions that build one can be checked against it. */
export type IconOptions = {
  attribute?: string;
  decimals?: number;
  customIcon?: string;
  /** "" auto, "none", or a glyph name. */
  iconStyle?: string;
  /** Color Method: "" Global Settings, "none", or "custom" with accentColor
   *  as the Active Color. */
  accentStyle?: string;
  accentColor?: string;
  /** Border: "" (Active On), "always", or "off" — visibility only, independent
   *  of accentStyle/accentColor, which decide the colour it (and the icon)
   *  would use. */
  borderStyle?: string;
  /** The global fallback ring colour on "": stands in for a value-less
   *  device's static ring, and for the built-in on-state green everywhere
   *  else — see the check near the end of `deviceIconState`. */
  defaultAccentColor?: string;
  /** "" auto, "off", or "custom" with gaugeColor. */
  gaugeStyle?: string;
  gaugeColor?: string;
  /** "" auto (numbers only), "on" always, "off" never. */
  textStyle?: string;
  /** Point size for the reading. Out of range or unparseable falls back to
   *  the default: settings can be hand-edited, and a 400px key is a blank
   *  one. */
  textSize?: number;
  /** Caption the key with the device's own name. Off when the key has a
   *  title: that occupies the same strip. */
  showName?: boolean;
  /** The scale this device's temperature readings are on. Fahrenheit when
   *  absent — see `accentFor`. Global, because it is a fact about the hub. */
  temperatureUnit?: TemperatureUnit;
  /** What this key prints after a temperature: "" auto, "deg" for a bare
   *  degree, or "F"/"C" stated outright. Per-key, and only the suffix — it
   *  never changes which scale the reading is read on. */
  unitStyle?: string;
};

export function deviceIconState(
  device: Device | undefined,
  status: ConnectionStatus,
  opts: IconOptions = {},
): IconState {
  const customIcon = opts.customIcon;

  const failure = statusIconState(status, customIcon);
  if (failure) return failure;
  if (!device) return { kind: "missing", customIcon };

  const state: IconState = { kind: "ok", customIcon };
  if (
    opts.textSize !== undefined &&
    opts.textSize >= TEXT_SIZE_RANGE.min &&
    opts.textSize <= TEXT_SIZE_RANGE.max
  ) {
    state.textSize = Math.round(opts.textSize);
  }
  if (opts.showName) state.name = device.label;
  const attributes = device.attributes;

  // The override names a *family*; `glyphFor` still swaps it to the variant
  // the device's own state calls for.
  state.glyph = opts.iconStyle === "none" ? undefined : glyphFor(device, opts.iconStyle);

  // What this key is *about*: the user's pick, or — when they left it on
  // Automatic — the **Primary Attribute** the device's capability row names.
  // Deriving it from `BY_CAPABILITY` rather than restating the ranking here is
  // what keeps the glyph, the reading and the ring on one capability: a lock
  // that is also a battery draws, prints and rings as a lock.
  const attribute = opts.attribute || primaryAttributeFor(device);

  // Whether the reading is a word the glyph and ring already say ("Motion",
  // "Clear", "Open") rather than a number no icon can express ("71°").
  let stateWord = false;

  if (attribute) {
    const raw = attributes[attribute];
    const label = labelFor(attribute, raw);
    stateWord = label !== undefined;
    const asNumber = num(raw);
    state.text =
      label ??
      (asNumber !== undefined
        ? // toFixed throws RangeError below 0, and settings can be hand-edited.
          asNumber.toFixed(Math.max(0, opts.decimals ?? 0)) +
          unitFor(attribute, opts.unitStyle, opts.temperatureUnit)
        : // Only a reading the user asked for is worth printing raw: an
          // Automatic key on a device that reports nothing yet should stay
          // blank rather than say "--".
          (opts.attribute ? String(raw ?? "--") : undefined));
  }

  if (typeof attributes.switch === "string") {
    state.on = attributes.switch === "on";
  }

  let dimmerOff = false;
  const level = num(attributes.level);
  if (level !== undefined && device.capabilities.includes("SwitchLevel")) {
    state.level = level;
    if (state.text === undefined) state.text = `${Math.round(level)}%`;
    // The hub keeps reporting the last level while a dimmer is off, and "60%"
    // on a dark key reads as a lie rather than as a memory. The arc says the
    // same thing louder, so it goes with the text — not one without the other.
    // Only on Automatic: an attribute the user picked is one they asked to see.
    if (state.on === false && !opts.attribute && attribute === "level") {
      state.text = undefined;
      dimmerOff = true;
    }
  }

  // The one device whose reading and whose signal are different attributes:
  // `position` is what a shade prints — "60%" says more than "Part Open" — and
  // `windowShade` is what it rings, so the capability row cannot name both.
  const shade = attributes.windowShade ?? attributes.windowBlind;
  if (typeof shade === "string") {
    state.color = accentFor("windowShade", shade);
  }

  const position = num(attributes.position);
  if (state.level === undefined && position !== undefined) state.level = position;

  // An attribute with bounds gets the same arc, when a dimmer or a shade has
  // not already claimed it.
  if (state.level === undefined && attribute) {
    state.level = gaugeFor(attribute, num(attributes[attribute]));
  }

  // After the last writer, or `level`'s own PERCENT gauge puts the arc straight
  // back — the two fallbacks above both re-derive it from the same attribute.
  if (dimmerOff) state.level = undefined;

  // hue and saturation survive a switch into colour-temperature mode, where
  // they go on describing a colour the bulb stopped showing — so in CT mode the
  // kelvin below is the only truth, not merely the fallback.
  const ct = attributes.colorMode === "CT";
  const hue = num(attributes.hue);
  const saturation = num(attributes.saturation);
  // An **Override On Color** stands the bulb's own colour down rather than
  // being painted over it further below: the two are both answers to "what
  // colour is this key when it's on", and the user's answer wins. Skipping it
  // here rather than overwriting it later is what keeps the override out of the
  // *inactive* and *notable* colours, which are not that question.
  const bulbColor = !(opts.accentStyle === "custom" && opts.accentColor);
  if (bulbColor && state.on && !ct && hue !== undefined && saturation !== undefined) {
    state.color = hsvToCss(hue, saturation, level ?? 100);
  }

  const kelvin = num(attributes.colorTemperature);
  if (bulbColor && state.on && state.color === undefined && kelvin !== undefined) {
    state.color = kelvinToCss(kelvin);
  }

  // Last, and only into an empty slot. `accent()` reads state.color ahead of
  // on/off, so writing here gets the ranking — bulb colour, then attribute,
  // then switch or lock — without a fourth branch over there.
  if (attribute) {
    const tinted = ATTRIBUTE_STYLES[attribute]?.tintsText;
    const accent = accentFor(attribute, attributes[attribute], opts.temperatureUnit);
    if (tinted) state.textColor = accent;
    else if (state.color === undefined) state.color = accent;
  }

  // **Override On Color** is a per-key stand-in for the global Default Accent,
  // not a paint-over: it fills the same slot, so it recolours the active state
  // and leaves the rest of the language alone. A key set to it still greys when
  // its device goes inactive and still goes amber when something is notable —
  // which is the point of the colour rule, and is exactly what the old
  // unconditional override at the bottom of this function broke.
  const onColor =
    opts.accentStyle === "custom" && opts.accentColor ? opts.accentColor : opts.defaultAccentColor;

  // A resting attribute yields the slot rather than filling it with a colour
  // of its own — that yielding is what lets the accent reach a contact sensor
  // or a healthy battery at all (ADR-0008). Unconditional and before the
  // overrides below, so the marker can never survive into the renderer.
  if (state.color === RESTING_ACCENT) state.color = onColor ?? ACCENT.on;
  // Same marker, same swap: a tinting attribute puts it in textColor instead,
  // and the sentinel is not a colour any renderer can draw.
  if (state.textColor === RESTING_ACCENT) state.textColor = onColor ?? ACCENT.on;

  // The same colour stands in for the built-in "on" green everywhere, not only
  // on a value-less device (a bare button, ringed statically since it has no
  // on/off signal to begin with) — a switch/lock/shade left "on" with no bulb
  // colour or attribute tint gets it too, so one setting recolours every
  // action's on-state ring instead of just the buttons'.
  // Not for an attribute that tints its text: a temperature has already spent
  // its colour on the number, and ringing it as well says "state" beside a
  // reading that has none — and says it in a colour that contradicts the tint.
  if (
    opts.accentStyle !== "none" &&
    state.color === undefined &&
    state.on !== false &&
    !(attribute && ATTRIBUTE_STYLES[attribute]?.tintsText)
  ) {
    state.color = onColor;
  }

  // Overrides last, so each one overrules a finished automatic answer rather
  // than racing it. Anything unrecognised falls through as "auto".
  if (opts.gaugeStyle === "off") state.level = undefined;
  // Only against an arc that exists: a colour with nothing to paint would still
  // be a distinct render-cache key, and the same key would then draw twice.
  else if (opts.gaugeStyle === "custom" && opts.gaugeColor && state.level !== undefined) {
    state.levelColor = opts.gaugeColor;
  }

  if (!showsText(opts.textStyle, stateWord, Boolean(state.glyph))) state.text = undefined;

  if (opts.accentStyle === "none") {
    // `on` too, not just the colour: accent() falls back to on/off, so clearing
    // one and not the other leaves the ring exactly where it was. And the
    // reading with them: "no accent" means the key goes back to plain white.
    state.color = undefined;
    state.on = undefined;
    state.textColor = undefined;
  }
  // No "custom" branch here on purpose. It used to overwrite `state.color`
  // outright, which painted an away presence sensor, a closed window and a
  // clear smoke detector in the on-state colour — it is applied as `onColor`
  // above instead, into the one slot the active state uses.

  if (opts.borderStyle === "always" || opts.borderStyle === "off") {
    state.border = opts.borderStyle;
  }

  return state;
}

/** Which appearance rows mean anything for this key.
 *
 *  Here, beside `deviceIconState`, and fed the same options. Not derived from a
 *  render: that says what the key looks like at this reading, and a row must not
 *  appear and disappear as a dimmer goes off or a sensor fires. So a new signal
 *  in `deviceIconState` has to be added here too.
 *
 *  `undefined` device is the pre-selection panel. */
export function keyControls(device: Device | undefined, opts: IconOptions = {}) {
  const attribute = opts.attribute || (device && primaryAttributeFor(device));
  const style = attribute === undefined ? undefined : ATTRIBUTE_STYLES[attribute];
  const temperature = attribute === "temperature";
  const a: Device["attributes"] = device?.attributes ?? {};
  const dimmer =
    (device?.capabilities.includes("SwitchLevel") ?? false) && a.level !== undefined && a.level !== null;
  const positioned = a.position !== undefined && a.position !== null;
  const reading = attribute === undefined ? null : (a[attribute] ?? null);

  // Whether the key prints a number rather than a word. The style table is the
  // authority where it has labels, the reading decides for the fields a driver
  // invents, and nothing read yet stays numeric.
  const numeric = style?.labels
    ? false
    : reading === null || reading === "" || !Number.isNaN(Number(reading));
  const glyph = device !== undefined && opts.iconStyle !== "none" && glyphFor(device, opts.iconStyle) !== undefined;
  const text = device
    ? attribute !== undefined && showsText(opts.textStyle, style?.labels !== undefined, glyph)
    : opts.textStyle !== "off";

  return {
    // Only which wording the Border's default option gets: "By value" or not.
    accentByValue:
      !device ||
      typeof a.switch === "string" ||
      typeof a.lock === "string" ||
      typeof a.windowShade === "string" ||
      typeof a.windowBlind === "string" ||
      typeof a.door === "string" ||
      typeof a.valve === "string" ||
      dimmer ||
      positioned ||
      style?.accent !== undefined ||
      style?.thresholds !== undefined,
    // The three places `deviceIconState` sets `state.level`.
    gauge: device !== undefined && (dimmer || positioned || style?.gauge !== undefined),
    temperature,
    textSize: text,
    decimals: text && numeric,
    unitLabel: text && temperature,
  };
}
