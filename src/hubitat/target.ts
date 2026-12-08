import { hub } from "./hub";
import { byLabel } from "./store";
import type { ConnectionStatus, Device } from "./types";

/** The two kinds of thing a Hub Control key can point at. Scenes are a
 *  separate action (Activate Scene) — a scene is fired, not held, so it
 *  never fit the same "set to a value" shape as Mode/HSM. */
export type HubTarget = "mode" | "hsm";

export type TargetOption = { value: string; label: string };

/** The exact strings Hubitat's /hsm/{state} endpoint accepts. */
export const HSM_STATES: TargetOption[] = [
  { value: "armAway", label: "Arm Away" },
  { value: "armHome", label: "Arm Home" },
  { value: "armNight", label: "Arm Night" },
  { value: "disarm", label: "Disarm" },
];

/** Hubitat scene activators are switches whose driver name mentions "Scene". */
export function isSceneDevice(device: Device): boolean {
  return /scene/i.test(device.name) && device.commands.includes("on");
}

function isHsmState(value: string): boolean {
  return HSM_STATES.some((s) => s.value === value);
}

/** Everything that varies per target. Keeping the rules for a target
 *  adjacent — rather than as separate switches spread across an action —
 *  is the point: a new target cannot be half-added, because the type demands
 *  every rule and the compiler enforces it. */
type TargetRules = {
  /** The panel's name for this target. */
  label: string;
  /** What the hub is set to right now, as words; "" when there is no answer. */
  current(): Promise<string>;
  /** Options to offer in the property inspector. */
  options(): TargetOption[] | Promise<TargetOption[]>;
  /** Does `value` still belong to this target? Guards the hub write.
   *
   *  Mode ids and HSM states overlap in shape (small strings and integers),
   *  so a `value` left over from a previous `target` would otherwise sail
   *  through and act on something unrelated. The property inspector clears
   *  `value` on a target switch, but that is a UI nicety, not a trust
   *  boundary — this is the guard that actually stops it. */
  validate(value: string): boolean | Promise<boolean>;
  /** Can `value` be shown as stale without a live request? Cheap and
   *  synchronous by contract: this runs on the render path, which must never
   *  fetch. */
  looksStale(value: string, status: ConnectionStatus): boolean;
  activate(value: string): Promise<boolean>;
  /** Is the hub in the state `value` would put it in? `undefined` while that is
   *  not known yet. Synchronous for the same render-path reason as looksStale. */
  isActive(value: string): boolean | undefined;
};

/** What HSM reports back for each state the key can send. Not the same words:
 *  armAway is answered by armedAway, and disarm by either of two. */
const HSM_REPORTED: Record<string, string[]> = {
  armAway: ["armedAway"],
  armHome: ["armedHome"],
  armNight: ["armedNight"],
  disarm: ["disarmed", "allDisarmed"],
};

const TARGETS: Record<HubTarget, TargetRules> = {
  mode: {
    label: "Hub Mode",
    // Tracked from the socket and every refresh, like hub.hsm().
    current: async () => hub.currentMode ?? (await hub.modes()).find((m) => m.active)?.name ?? "",
    // The hub returns modes in creation order; sort so this dropdown reads
    // like the other one.
    options: async () => (await hub.modes()).map((m) => ({ value: m.id, label: m.name })).sort(byLabel),
    // A known id skips the hub: after MODES_TTL_MS hub.modes() is a request,
    // and it would sit in series in front of every press's setMode.
    validate: async (value) =>
      hub.modeName(value) !== undefined || (await hub.modes()).some((m) => m.id === value),
    // Answered from the cached list only: the render path must never fetch.
    looksStale: (value) => hub.isMissingMode(value),
    activate: (value) => hub.setMode(value),
    // The key stores a mode id; the socket reports a name.
    isActive: (value) => {
      const current = hub.currentMode;
      if (current === undefined) return undefined;
      if (current === value) return true;
      const name = hub.modeName(value);
      return name === undefined ? undefined : current === name;
    },
  },

  hsm: {
    label: "Safety Monitor",
    current: () => hub.hsm(),
    options: () => HSM_STATES,
    validate: isHsmState,
    looksStale: (value) => !isHsmState(value),
    activate: (value) => hub.setHsm(value),
    isActive: (value) => {
      const current = hub.hsmStatus;
      return current === undefined ? undefined : (HSM_REPORTED[value]?.includes(current) ?? false);
    },
  },
};

/** `target` is typed, but it arrives from saved settings — a profile written by
 *  an older or newer build can name a target this one has never heard of, and
 *  an unguarded `TARGETS[target]` throws. `looksStale` runs on the render path,
 *  where that means a key that never draws. Fail closed instead. */
export async function options(target: HubTarget): Promise<TargetOption[]> {
  return (await TARGETS[target]?.options()) ?? [];
}

/** Every target the panel can offer, each with its choices. */
export async function targetList(): Promise<(TargetOption & { options: TargetOption[] })[]> {
  return await Promise.all(
    (Object.keys(TARGETS) as HubTarget[]).map(async (value) => ({
      value,
      label: TARGETS[value].label,
      options: await options(value),
    })),
  );
}

export async function current(target: HubTarget): Promise<string> {
  return (await TARGETS[target]?.current()) ?? "";
}

export async function validate(target: HubTarget, value: string): Promise<boolean> {
  return (await TARGETS[target]?.validate(value)) ?? false;
}

export function looksStale(target: HubTarget, value: string, status: ConnectionStatus): boolean {
  return TARGETS[target]?.looksStale(value, status) ?? true;
}

export function isActive(target: HubTarget, value: string): boolean | undefined {
  return TARGETS[target]?.isActive(value);
}

/** How a key pointed at `value` should look. Stale outranks lit, and an unknown
 *  current state is lit (ADR-0011). */
export function keyState(target: HubTarget, value: string, status: ConnectionStatus): "stale" | "lit" | "dim" {
  if (looksStale(target, value, status)) return "stale";
  return isActive(target, value) === false ? "dim" : "lit";
}

export async function activate(target: HubTarget, value: string): Promise<boolean> {
  return (await TARGETS[target]?.activate(value)) ?? false;
}
