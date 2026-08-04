import { hub } from "./hub";
import { byLabel } from "./store";
import type { ConnectionStatus, Device } from "./types";

/** The three kinds of thing a Hub Control key can point at. */
export type HubTarget = "mode" | "hsm" | "scene";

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

/** Only meaningful once the device store has loaded — see `scene.validate`. */
function isKnownScene(value: string): boolean {
  const device = hub.device(value);
  return device !== undefined && isSceneDevice(device);
}

/** Everything that varies per target. Keeping the four rules for a target
 *  adjacent — rather than as four separate switches spread across an action —
 *  is the point: a new target cannot be half-added, because the type demands
 *  all four and the compiler enforces it. */
type TargetRules = {
  /** Options to offer in the property inspector. */
  options(): TargetOption[] | Promise<TargetOption[]>;
  /** Does `value` still belong to this target? Guards the hub write.
   *
   *  Mode ids, HSM states, and scene device ids all overlap in shape (small
   *  strings and integers), so a `value` left over from a previous `target`
   *  would otherwise sail through and act on something unrelated. The property
   *  inspector clears `value` on a target switch, but that is a UI nicety, not
   *  a trust boundary — this is the guard that actually stops it. */
  validate(value: string): boolean | Promise<boolean>;
  /** Can `value` be shown as stale without a live request? Cheap and
   *  synchronous by contract: this runs on the render path, which must never
   *  fetch. */
  looksStale(value: string, status: ConnectionStatus): boolean;
  activate(value: string): Promise<boolean>;
};

const TARGETS: Record<HubTarget, TargetRules> = {
  mode: {
    // The hub returns modes in creation order; sort so this dropdown reads
    // like the other two.
    options: async () => (await hub.modes()).map((m) => ({ value: m.id, label: m.name })).sort(byLabel),
    validate: async (value) => (await hub.modes()).some((m) => m.id === value),
    // Checking a mode id needs hub.modes(), a live request, which does not
    // belong on the render path. A mismatched mode renders "ok" and is caught
    // for real by validate() when the key is actually pressed.
    looksStale: () => false,
    activate: (value) => hub.setMode(value),
  },

  hsm: {
    options: () => HSM_STATES,
    validate: isHsmState,
    looksStale: (value) => !isHsmState(value),
    activate: (value) => hub.setHsm(value),
  },

  scene: {
    options: () =>
      hub
        .devices()
        .filter(isSceneDevice)
        .map((d) => ({ value: d.id, label: d.label }))
        .sort(byLabel),
    // The device store only fills in once the first refresh() resolves; right
    // after configure() (status "connecting") every id looks unknown, which
    // would wrongly reject a value the hub might well accept. Let it through
    // and leave the hub's own response as the source of truth in that window.
    validate: (value) => hub.status === "connecting" || isKnownScene(value),
    looksStale: (value, status) => status === "online" && !isKnownScene(value),
    activate: (value) => hub.send(value, "on"),
  },
};

/** `target` is typed, but it arrives from saved settings — a profile written by
 *  an older or newer build can name a target this one has never heard of, and
 *  an unguarded `TARGETS[target]` throws. `looksStale` runs on the render path,
 *  where that means a key that never draws. Fail closed instead. */
export async function options(target: HubTarget): Promise<TargetOption[]> {
  return (await TARGETS[target]?.options()) ?? [];
}

export async function validate(target: HubTarget, value: string): Promise<boolean> {
  return (await TARGETS[target]?.validate(value)) ?? false;
}

export function looksStale(target: HubTarget, value: string, status: ConnectionStatus): boolean {
  return TARGETS[target]?.looksStale(value, status) ?? true;
}

export async function activate(target: HubTarget, value: string): Promise<boolean> {
  return (await TARGETS[target]?.activate(value)) ?? false;
}
