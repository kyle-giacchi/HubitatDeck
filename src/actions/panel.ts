import type { JsonObject } from "@elgato/utils";

import type { ConnectionStatus } from "../hubitat/types";
import type { TUNABLE_LADDERS } from "../render/style";
import type { CommandArg, CommandOption } from "./base";

/** One entry in any device/attribute/command picker the panel renders. */
export type DeviceOption = { value: string; label: string; group?: string };

/** Appended to every push by `RenderedAction.push` — never set by an action. */
type PanelCommon = {
  status: ConnectionStatus;
  settings: JsonObject;
  preview: string;
  /** The **Threshold Ladders** the shared Appearance section lets the user
   *  tune, with our defaults — every panel injects that section, so it rides
   *  on both payload shapes. See `TUNABLE_LADDERS`. */
  ladders: typeof TUNABLE_LADDERS;
};

export type DevicesPayload = PanelCommon & {
  event: "devices";
  devices: DeviceOption[];
  attributes?: DeviceOption[];
  /** Appended by `RenderedAction.push` for every "devices" event — the same
   *  table `glyphFor` reads, so a new glyph never needs an HTML edit. */
  glyphs?: DeviceOption[];
  /** Whether the selected device has any on/off-style signal — decides
   *  whether the Ring select's default option reads "Default (By value)" or
   *  plain "Default". See `hasAccentSignal`. */
  accentByValue?: boolean;
  /** Whether a Gauge Ring is possible for this device and attribute at all —
   *  appended by `RenderedAction.push`. The panel hides the row when it isn't.
   *  See `hasGauge`. */
  gauge?: boolean;
  /** Whether the key prints a number rather than a state word, which is what
   *  Decimals and the unit suffix are for. Device Status only. */
  numeric?: boolean;
  current?: string;
  commands?: CommandOption[];
  /** What "On Press" should show selected on a fresh key, before any command
   *  is saved — see defaultPressCommand(). */
  defaultCommand?: string;
  arg?: CommandArg | null;
  longPressArg?: CommandArg | null;
  /** `#rrggbb` the selected bulb is showing now, so an unset colour picker
   *  opens on it. Display only — never saved into the key's settings. */
  colorSeed?: string;
  cycle?: number[];
};

export type TargetsPayload = PanelCommon & {
  event: "targets";
  mode: DeviceOption[];
  hsm: DeviceOption[];
  current: string;
};

/** Sent bare, straight from `plugin.ts` — a nudge to re-request, not data. */
export type HubStatusPayload = { event: "hubStatus" };

export type PanelPayload = DevicesPayload | TargetsPayload | HubStatusPayload;

/** What an action's `sendOptions` builds — `push` fills in the rest. */
export type PanelBody = Omit<DevicesPayload, keyof PanelCommon> | Omit<TargetsPayload, keyof PanelCommon>;

/** The panel's own name for "send me my option lists". Two names for one
 *  request, because two generations of panel markup ask for it. */
export const OPTION_REQUESTS = ["getDevices", "getTargets", "refresh"] as const;
export type OptionRequest = (typeof OPTION_REQUESTS)[number];

/** Discards the key's custom icon — the one panel request that isn't asking
 *  for option lists. */
export const CLEAR_ICON = "clearIcon";
