import {
  action,
  type KeyDownEvent,
  type KeyUpEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { byLabel } from "../hubitat/store";
import type { Device } from "../hubitat/types";
import { hexToHsv, hsvToHex, type IconOptions } from "../render/icon";
import { createPressTimer } from "../render/press-timer";
import { ATTRIBUTE_STYLES } from "../render/style";
import {
  attributeForCommand,
  commandArg,
  commandOptions,
  commandsFor,
  defaultPressCommand,
  nextCycleValue,
  toggleCommand,
} from "./base";
import { DeviceKey, type KeySettings, type PanelAction } from "./rendered-action";

export type DeviceControlSettings = KeySettings & {
  /** Which reading the key draws. Absent means the device's own primary state
   *  — a bulb's on/off, a lock's locked/unlocked — which is what a key built
   *  purely to press wants. */
  attribute?: string;
  decimals?: number;
  /** "" auto, "deg", "F", or "C" — see `unitFor`. */
  unitStyle?: string;
  /** "" defers to the global "Temperature Units" setting, "F"/"C" states the
   *  scale this device's own raw number is already on — a cloud/weather
   *  driver whose readings carry no unit metadata needs this per device, since
   *  a single global setting cannot describe two devices on different scales. */
  sourceUnit?: "" | "F" | "C";
  command?: string;
  value?: string | number;
  /** "none" is a key that only displays: a sensor has nothing to send, and a
   *  user can choose it for anything else. */
  tapBehavior?: "toggle" | "set" | "cycle" | "none";
  /** Comma-separated, e.g. "25, 50, 100". */
  cycleValues?: string;
  longPressCommand?: string;
  longPressValue?: string | number;
};

/** Attributes we know how to style (temperature, humidity, switch, ...) first,
 *  alphabetically; everything else — a chatty driver's dozens of unstyled
 *  fields — alphabetically after. A weather driver reports ~90 attributes;
 *  without this the ones actually worth picking are buried under the rest. */
export function attributesFor(device: Device): string[] {
  const names = Object.keys(device.attributes);
  const styled = names.filter((a) => a in ATTRIBUTE_STYLES).sort();
  const rest = names.filter((a) => !(a in ATTRIBUTE_STYLES)).sort();
  return [...styled, ...rest];
}

/** Clamps to whatever range base.ts says the command accepts — the same table
 *  the property inspector hints from, so what the panel promises and what the
 *  hub is sent cannot disagree. */
function clamp(command: string, value: string | number | undefined): string | number | undefined {
  const arg = commandArg(command);
  // Number("") is 0: a blank box must not become "set to 0".
  if (value === undefined || value === "" || arg === undefined || !("min" in arg)) return value;
  const n = Number(value);
  return Number.isNaN(n) ? value : Math.min(Math.max(n, arg.min), arg.max);
}

/** setColor takes a map, not a scalar. The panel stores the swatch's hex, so
 *  this is where it becomes something the hub understands. Anything that is not
 *  a hex colour goes through untouched — the hub rejects what it cannot read,
 *  and #12's logging now says so.
 *  hub.ts's OPTIMISTIC table applies the map's hue/saturation/level locally. */
function colorValue(value: string | number | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const hsv = hexToHsv(value);
  return hsv && JSON.stringify(hsv);
}

/** `#rrggbb` for the colour a bulb is showing right now, so the panel's picker
 *  opens on it rather than on white.
 *
 *  Undefined in colour-temperature mode: hue and saturation survive the switch
 *  to CT and would seed the swatch with a colour the bulb is not showing. Same
 *  staleness rule the render path applies (icon.ts). */
function currentColorHex(device: Device): string | undefined {
  if (device.attributes.colorMode === "CT") return undefined;
  const hue = Number(device.attributes.hue);
  const saturation = Number(device.attributes.saturation);
  if (Number.isNaN(hue) || Number.isNaN(saturation)) return undefined;
  const level = Number(device.attributes.level);
  return hsvToHex(hue, saturation, Number.isNaN(level) ? 100 : level);
}

/** Before the picker, setColor's Value was a hand-typed Hubitat map. Convert it
 *  to the hex the picker speaks, once — anything that is not such a map, an
 *  already-migrated hex included, is left exactly as it was. Out-of-range
 *  numbers clamp rather than disqualify: `{"hue":300}` (degrees, the likely
 *  typo) clamps to the top of the 0-100 wheel and lands on red — wrong, but
 *  visible in the swatch and correctable, where leaving it strands the key
 *  showing JSON in a hex field. */
function migrateColorMap(value: string | number | undefined): string | undefined {
  if (typeof value !== "string" || !value.trim().startsWith("{")) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;

  const map = parsed as Record<string, unknown>;
  if (map.hue === undefined) return undefined;
  const to100 = (raw: unknown, fallback: number) => {
    const n = Number(raw);
    return Number.isNaN(n) ? fallback : Math.min(Math.max(n, 0), 100);
  };
  return hsvToHex(to100(map.hue, 0), to100(map.saturation, 100), to100(map.level, 100));
}

function parseCycleValues(raw: string | undefined): number[] {
  return (raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "") // Number("") is 0, not NaN — an empty entry must not become a phantom "0".
    .map(Number)
    .filter((n) => !Number.isNaN(n));
}

/** The list as the key will really walk it: clamped to the command's range,
 *  de-duplicated, ascending. */
function cycleList(command: string, raw: string | undefined): number[] {
  const values = parseCycleValues(raw).map((v) => Number(clamp(command, v)));
  return [...new Set(values)].sort((a, b) => a - b);
}

/** All press logic, kept pure so it is testable without Stream Deck. */
export function resolvePress(
  device: Device | undefined,
  settings: DeviceControlSettings,
): { command: string; value?: string | number } | undefined {
  if (!device) return undefined;

  const behavior = settings.tapBehavior ?? "toggle";

  // A display-only key. Checked before `command`, which an earlier
  // configuration may well have left saved.
  if (behavior === "none") return undefined;

  if (behavior === "toggle") {
    const command = toggleCommand(device);
    return command ? { command } : undefined;
  }

  const command = settings.command;
  if (!command || !commandsFor(device).includes(command)) return undefined;

  // "toggle" is synthetic (base.ts) — never a real Hubitat command — so even
  // when a user picks it explicitly as the "set"/"cycle" command, resolve it
  // to whatever on/off/lock/unlock actually applies before it reaches the hub.
  if (command === "toggle") {
    const resolved = toggleCommand(device);
    return resolved ? { command: resolved } : undefined;
  }

  if (behavior === "cycle") {
    const attribute = attributeForCommand(command);
    const values = cycleList(command, settings.cycleValues);
    // No list and no reading: nextCycleValue would invent a 0 and turn the light off.
    if (values.length === 0 && Number.isNaN(Number(device.attributes[attribute]))) return undefined;
    const current = Number(device.attributes[attribute]);
    const next = nextCycleValue(values, Number.isNaN(current) ? undefined : current);
    // Still clamped: with no list, `next` is the reading itself.
    return { command, value: clamp(command, next) };
  }

  if (command === "setColor") {
    return { command, value: colorValue(settings.value) ?? settings.value };
  }

  return { command, value: clamp(command, settings.value) };
}

@action({ UUID: "com.hubitatdeck.plugin.device-control" })
export class DeviceControl extends DeviceKey<DeviceControlSettings> {
  readonly #timers = new Map<string, ReturnType<typeof createPressTimer>>();
  /** Counts panel pushes, so a slow follow-up can tell it has been overtaken. */
  #pushes = 0;

  /** The only action with a press, so the only one with a timer to release
   *  alongside the subscription the base class owns. */
  override onWillDisappear(ev: WillDisappearEvent<DeviceControlSettings>): void {
    super.onWillDisappear(ev);
    this.#timers.get(ev.action.id)?.cancel();
    this.#timers.delete(ev.action.id);
  }

  override onKeyDown(ev: KeyDownEvent<DeviceControlSettings>): void {
    const settings = ev.payload.settings;
    // A press whose keyUp never arrives — profile switch, deck sleep, a Stream
    // Deck restart mid-hold — leaves the old timer's timeout live and
    // unreachable, and it fires onLongPress on a key nobody is holding.
    this.#timers.get(ev.action.id)?.cancel();
    const timer = createPressTimer({
      onTap: () => void this.#press(ev, settings, false),
      // With no long-press command, a slow press is still a tap.
      onLongPress: () => void this.#press(ev, settings, Boolean(settings.longPressCommand)),
    });
    this.#timers.set(ev.action.id, timer);
    timer.down();
  }

  override onKeyUp(ev: KeyUpEvent<DeviceControlSettings>): void {
    this.#timers.get(ev.action.id)?.up();
  }

  protected override iconOptions(settings: DeviceControlSettings, title: string): IconOptions {
    const base = super.iconOptions(settings, title);
    return {
      ...base,
      attribute: settings.attribute,
      decimals: Number(settings.decimals) || 0,
      unitStyle: settings.unitStyle,
      // Per-key wins over the global override — it's a fact about this one
      // device's reading, not the hub as a whole.
      temperatureUnit:
        settings.sourceUnit === "F" || settings.sourceUnit === "C"
          ? settings.sourceUnit
          : base.temperatureUnit,
    };
  }

  protected override async sendOptions(
    panel: PanelAction<DeviceControlSettings>,
    settings: DeviceControlSettings,
  ): Promise<void> {
    await this.#sendOptions(panel, settings);
  }

  async #sendOptions(
    panel: PanelAction<DeviceControlSettings>,
    settings: DeviceControlSettings,
    /** False on the follow-up push, so a refine cannot schedule another one.
     *  hub.deviceDetails caches a failure, but cachedDeviceDetails reports
     *  "failed" and "not fetched" identically — without this flag a hub that
     *  refuses would loop forever. */
    refine = true,
  ): Promise<void> {
    const push = ++this.#pushes;
    const selected = settings.deviceId ? hub.device(settings.deviceId) : undefined;
    const details = selected ? hub.cachedDeviceDetails(selected.id) : undefined;
    const commands = selected ? commandsFor(selected) : [];
    const attributes = selected ? attributesFor(selected) : [];

    // Picking a new device leaves the old commands saved, and the selects
    // re-apply them — so the panel keeps showing commands the new device does
    // not have. The same is true of the attribute, and of a value that is no
    // longer in the enum behind its command. Only prune when the device is
    // actually known: a hub blip empties the store and must not wipe a working
    // key.
    const stale: Array<keyof DeviceControlSettings> = selected
      ? (["command", "longPressCommand"] as const).filter(
          (key) => settings[key] && !commands.includes(settings[key] as string),
        )
      : [];
    if (selected && settings.attribute && !attributes.includes(settings.attribute)) {
      stale.push("attribute");
    }

    // Read off the *pruned* commands: an arg for a command that was just
    // cleared would draw a Value box belonging to nothing.
    const kept = stale.length
      ? { ...settings, ...Object.fromEntries(stale.map((key) => [key, undefined])) }
      : settings;
    const arg = commandArg(kept.command, details);
    const longPressArg = commandArg(kept.longPressCommand, details);

    if (selected) {
      const staleValue = (key: "value" | "longPressValue", a: typeof arg) =>
        a !== undefined &&
        "values" in a &&
        kept[key] !== undefined &&
        kept[key] !== "" &&
        !a.values.includes(String(kept[key]));

      if (staleValue("value", arg)) stale.push("value");
      if (staleValue("longPressValue", longPressArg)) stale.push("longPressValue");
    }

    // Both edits to the saved settings ride in one write: clearing what no
    // longer applies, and the one-shot colour migration below.
    const patch: Partial<DeviceControlSettings> = Object.fromEntries(
      stale.map((key) => [key, undefined]),
    );
    for (const [command, value] of [
      ["command", "value"],
      ["longPressCommand", "longPressValue"],
    ] as const) {
      // hasOwn, not a truthiness check: a pruned key is *present* and
      // undefined, and migrating it would put back what was just cleared.
      if (kept[command] !== "setColor" || Object.hasOwn(patch, value)) continue;
      const hex = migrateColorMap(kept[value]);
      if (hex) patch[value] = hex;
    }

    if (Object.keys(patch).length) {
      settings = { ...settings, ...patch };
      await panel.setSettings(settings);
    }

    // The reading behind the chosen attribute, so the panel can confirm the
    // device+attribute pair without the user going to look at the key.
    const current =
      selected && settings.attribute ? (selected.attributes[settings.attribute] ?? null) : null;

    await this.push(settings, {
      event: "devices",
      // Every device, not just the ones with commands: one action now serves
      // the read-only key too, and a thermometer has to be pickable.
      devices: hub
        .devices()
        .map((d) => ({ value: d.id, label: d.label, group: d.room }))
        .sort(byLabel),
      attributes: attributes.map((a) => ({ value: a, label: a })),
      current: current === null ? "" : String(current),
      // Grouped Common / More / Advanced Options — nothing the hub reports is
      // hidden, it is only sorted by how likely it is to be wanted.
      commands: selected ? commandOptions(selected) : [],
      // What "On Press" shows selected before anything is saved — a fresh key
      // still does the right thing without opening the dropdown.
      defaultCommand: selected ? defaultPressCommand(selected) : undefined,
      // Whether each chosen command takes a value at all, and what it accepts.
      // Without this the panel offers the same free-text box for "on" as for
      // "setColorTemperature", and a value the hub ignores looks like a bug.
      arg: arg ?? null,
      longPressArg: longPressArg ?? null,
      // What the bulb is showing now, so the colour picker opens on it instead
      // of on white. Display only — never written into `value`, so an untouched
      // key still sends no argument at all.
      colorSeed: selected ? currentColorHex(selected) : undefined,
      // What the typed-in list actually parses to, in press order. "25, 50 100"
      // silently becomes a single value; echoing the result is the only way the
      // user finds out before the key misbehaves.
      cycle: cycleList(kept.command ?? "", settings.cycleValues),
    });

    // The panel renders immediately from bulk data; the arg boxes narrow from
    // free text to a real range or enum when the per-device fetch lands.
    if (refine && selected && !details) {
      const pushed = settings;
      void hub.deviceDetails(selected.id).then(() => {
        // A newer push (an edit, or another key's panel) owns the panel now.
        // Re-sending `pushed` would show, and could save, outdated settings.
        if (push === this.#pushes) return this.#sendOptions(panel, pushed, false);
      });
    }
  }

  async #press(
    ev: KeyDownEvent<DeviceControlSettings>,
    settings: DeviceControlSettings,
    long: boolean,
  ): Promise<void> {
    if (!settings.deviceId) {
      await ev.action.showAlert();
      return;
    }
    const device = hub.device(settings.deviceId);

    // Long press shares resolvePress's guards (commandsFor membership, clamp,
    // synthetic-toggle resolution) instead of posting the configured command
    // straight to the hub unchecked.
    const press = resolvePress(
      device,
      long
        ? { command: settings.longPressCommand, value: settings.longPressValue, tapBehavior: "set" }
        : settings,
    );

    if (!press) {
      // A tap with nothing to send is now a legitimate key — a thermometer, or
      // "Nothing" chosen deliberately — so it stays silent. A long press is
      // never configured by accident, so one that cannot resolve is still a
      // mistake worth showing.
      if (long) await ev.action.showAlert();
      return;
    }

    await this.feedback(ev.action, await hub.send(settings.deviceId, press.command, press.value));
  }
}
