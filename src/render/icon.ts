import type { ConnectionStatus, Device } from "../hubitat/types";

const SIZE = 144;
const CENTRE = SIZE / 2;
const ARC_RADIUS = 60;
const ARC_CIRCUMFERENCE = 2 * Math.PI * ARC_RADIUS;

const COLORS = {
  on: "#3ddc84",
  off: "#d64545",
  idle: "#3a3a3a",
  offline: "#242424",
  warn: "#c9302c",
  missing: "#5a4a1e",
  text: "#ffffff",
  dim: "#8a8a8a",
} as const;

export type IconState = {
  kind: "unconfigured" | "unauthorized" | "offline" | "missing" | "ok";
  on?: boolean;
  /** 0-100. Draws a progress arc when present. */
  level?: number;
  /** CSS colour for the key background, overriding on/off. */
  color?: string;
  /** Centre text, e.g. a sensor reading. */
  text?: string;
  /** Base64 data URI of a user-supplied icon. */
  customIcon?: string;
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Hubitat reports hue and saturation on a 0-100 scale, not 0-360 / 0-1. */
export function hsvToCss(hue: number, saturation: number, level: number): string {
  const degrees = Math.round((hue / 100) * 360);
  const lightness = Math.round((level / 100) * 50);
  return `hsl(${degrees}, ${Math.round(saturation)}%, ${lightness}%)`;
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
  if (state.color) return escapeXml(state.color);
  switch (state.kind) {
    case "ok":
      // A read-only sensor reports neither switch nor lock, so it has no on/off
      // concept at all. Painting it the "off" red made a healthy reading look
      // like a fault - and near-identical to the auth warning.
      if (state.on === undefined) return COLORS.idle;
      return state.on ? COLORS.on : COLORS.off;
    case "offline":
      return COLORS.offline;
    case "unauthorized":
      return COLORS.warn;
    case "missing":
      return COLORS.missing;
    default:
      return COLORS.idle;
  }
}

function badge(kind: IconState["kind"]): string {
  const label = { unconfigured: "SETUP", unauthorized: "AUTH", missing: "?", offline: "", ok: "" }[kind];
  if (!label) return "";
  return `<text x="${CENTRE}" y="${SIZE - 18}" font-family="sans-serif" font-size="20" font-weight="600" fill="${COLORS.text}" text-anchor="middle">${escapeXml(label)}</text>`;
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

function draw(state: IconState): string {
  const parts: string[] = [
    `<rect width="${SIZE}" height="${SIZE}" rx="18" fill="${background(state)}"/>`,
  ];

  if (state.customIcon) {
    parts.push(
      `<image x="32" y="32" width="80" height="80" preserveAspectRatio="xMidYMid meet" href="${escapeXml(state.customIcon)}"/>`,
    );
  }

  if (typeof state.level === "number") {
    const fraction = Math.min(Math.max(state.level, 0), 100) / 100;
    const filled = ARC_CIRCUMFERENCE * fraction;
    parts.push(
      `<circle cx="${CENTRE}" cy="${CENTRE}" r="${ARC_RADIUS}" fill="none" stroke="rgba(0,0,0,0.35)" stroke-width="8"/>`,
      `<circle cx="${CENTRE}" cy="${CENTRE}" r="${ARC_RADIUS}" fill="none" stroke="${COLORS.text}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${filled.toFixed(2)} ${ARC_CIRCUMFERENCE.toFixed(2)}" transform="rotate(-90 ${CENTRE} ${CENTRE})"/>`,
    );
  }

  if (state.text) {
    parts.push(
      `<text x="${CENTRE}" y="${CENTRE + 12}" font-family="sans-serif" font-size="34" font-weight="600" fill="${COLORS.text}" text-anchor="middle">${escapeXml(state.text)}</text>`,
    );
  }

  if (state.kind === "offline") {
    parts.push(
      `<line x1="24" y1="24" x2="120" y2="120" stroke="${COLORS.dim}" stroke-width="6" stroke-linecap="round"/>`,
    );
  }

  parts.push(badge(state.kind));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${parts.join("")}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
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

export function deviceIconState(
  device: Device | undefined,
  status: ConnectionStatus,
  opts: { attribute?: string; decimals?: number; customIcon?: string } = {},
): IconState {
  const customIcon = opts.customIcon;

  const failure = statusIconState(status, customIcon);
  if (failure) return failure;
  if (!device) return { kind: "missing", customIcon };

  const state: IconState = { kind: "ok", customIcon };
  const attributes = device.attributes;

  // An explicitly requested attribute wins: that is Device Status' whole job.
  if (opts.attribute) {
    const raw = attributes[opts.attribute];
    const asNumber = num(raw);
    state.text =
      asNumber !== undefined
        ? // toFixed throws RangeError below 0, and settings can be hand-edited.
          asNumber.toFixed(Math.max(0, opts.decimals ?? 0))
        : String(raw ?? "--");
  }

  if (typeof attributes.switch === "string") {
    state.on = attributes.switch === "on";
  }

  if (typeof attributes.lock === "string") {
    state.on = attributes.lock === "unlocked";
    if (!opts.attribute) state.text = attributes.lock === "locked" ? "Locked" : "Unlocked";
  }

  const level = num(attributes.level);
  if (level !== undefined && device.capabilities.includes("SwitchLevel")) {
    state.level = level;
  }

  const hue = num(attributes.hue);
  const saturation = num(attributes.saturation);
  if (state.on && hue !== undefined && saturation !== undefined) {
    state.color = hsvToCss(hue, saturation, level ?? 100);
  }

  const kelvin = num(attributes.colorTemperature);
  if (state.on && state.color === undefined && kelvin !== undefined) {
    state.color = kelvinToCss(kelvin);
  }

  return state;
}
