import streamDeck, {
  action,
  type DidReceiveSettingsEvent,
  type KeyDownEvent,
  type KeyUpEvent,
  type SendToPluginEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { byLabel } from "../hubitat/store";
import type { Device } from "../hubitat/types";
import { deviceIconState, renderIcon } from "../render/icon";
import { createPressTimer } from "../render/press-timer";
import {
  attributeForCommand,
  commandArg,
  commandOptions,
  commandsFor,
  nextCycleValue,
  toggleCommand,
} from "./base";
import { RenderedAction } from "./rendered-action";

export type DeviceControlSettings = {
  deviceId?: string;
  command?: string;
  value?: string | number;
  tapBehavior?: "toggle" | "set" | "cycle";
  /** Comma-separated, e.g. "25, 50, 100". */
  cycleValues?: string;
  longPressCommand?: string;
  longPressValue?: string | number;
  customIcon?: string;
  iconStyle?: string;
  accentStyle?: string;
  accentColor?: string;
  gaugeStyle?: string;
  textSize?: number;
};

/** Clamps to whatever range base.ts says the command accepts — the same table
 *  the property inspector hints from, so what the panel promises and what the
 *  hub is sent cannot disagree. */
function clamp(command: string, value: string | number | undefined): string | number | undefined {
  const arg = commandArg(command);
  if (value === undefined || arg === undefined || !("min" in arg)) return value;
  const n = Number(value);
  return Number.isNaN(n) ? value : Math.min(Math.max(n, arg.min), arg.max);
}

function parseCycleValues(raw: string | undefined): number[] {
  return (raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "") // Number("") is 0, not NaN — an empty entry must not become a phantom "0".
    .map(Number)
    .filter((n) => !Number.isNaN(n));
}

/** All press logic, kept pure so it is testable without Stream Deck. */
export function resolvePress(
  device: Device | undefined,
  settings: DeviceControlSettings,
): { command: string; value?: string | number } | undefined {
  if (!device) return undefined;

  const behavior = settings.tapBehavior ?? "toggle";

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
    const values = parseCycleValues(settings.cycleValues);
    const current = Number(device.attributes[attribute]);
    const next = nextCycleValue(values, Number.isNaN(current) ? undefined : current);
    return { command, value: clamp(command, next) };
  }

  return { command, value: clamp(command, settings.value) };
}

@action({ UUID: "com.hubitatdeck.plugin.device-control" })
export class DeviceControl extends RenderedAction<DeviceControlSettings> {
  readonly #timers = new Map<string, ReturnType<typeof createPressTimer>>();

  /** The only action with a press, so the only one with a timer to release
   *  alongside the subscription the base class owns. */
  override onWillDisappear(ev: WillDisappearEvent<DeviceControlSettings>): void {
    super.onWillDisappear(ev);
    this.#timers.get(ev.action.id)?.cancel();
    this.#timers.delete(ev.action.id);
  }

  override onKeyDown(ev: KeyDownEvent<DeviceControlSettings>): void {
    const settings = ev.payload.settings;
    const timer = createPressTimer({
      onTap: () => void this.#press(ev, settings, false),
      onLongPress: () => void this.#press(ev, settings, true),
    });
    this.#timers.set(ev.action.id, timer);
    timer.down();
  }

  override onKeyUp(ev: KeyUpEvent<DeviceControlSettings>): void {
    this.#timers.get(ev.action.id)?.up();
  }

  /** The property inspector asks for the device list; the plugin already has
   *  it. "refresh" is the same request with a re-read of the hub first. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, DeviceControlSettings>,
  ): Promise<void> {
    await super.onSendToPlugin(ev);
    const event = ev.payload?.event;
    if (event !== "getDevices" && event !== "refresh") return;
    await this.#sendOptions(ev.action, await ev.action.getSettings());
  }

  /** The command list depends on the device just picked, and Stream Deck does
   *  not echo the panel's own setSettings back to it — only here. So the panel
   *  cannot re-request; the plugin has to push. */
  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<DeviceControlSettings>): void {
    super.onDidReceiveSettings(ev);
    void this.#sendOptions(ev.action, ev.payload.settings);
  }

  async #sendOptions(
    action: { setSettings(settings: DeviceControlSettings): Promise<void> },
    settings: DeviceControlSettings,
    /** False on the follow-up push, so a refine cannot schedule another one.
     *  hub.deviceDetails caches a failure, but cachedDeviceDetails reports
     *  "failed" and "not fetched" identically — without this flag a hub that
     *  refuses would loop forever. */
    refine = true,
  ): Promise<void> {
    const selected = settings.deviceId ? hub.device(settings.deviceId) : undefined;
    const details = selected ? hub.cachedDeviceDetails(selected.id) : undefined;
    const commands = selected ? commandsFor(selected) : [];

    // Picking a new device leaves the old commands saved, and the selects
    // re-apply them — so the panel keeps showing commands the new device does
    // not have. The same is true of a value that is no longer in the enum
    // behind its command. Only prune when the device is actually known: a hub
    // blip empties the store and must not wipe a working key.
    const stale: Array<keyof DeviceControlSettings> = selected
      ? (["command", "longPressCommand"] as const).filter(
          (key) => settings[key] && !commands.includes(settings[key] as string),
        )
      : [];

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

    if (stale.length) {
      settings = { ...settings, ...Object.fromEntries(stale.map((key) => [key, undefined])) };
      await action.setSettings(settings);
    }

    await streamDeck.ui.sendToPropertyInspector({
      event: "devices",
      status: hub.status,
      // The panel never sees its own writes, so this is also how it learns
      // which fields the chosen press behaviour should show.
      settings,
      devices: hub
        .devices()
        .filter((d) => commandsFor(d).length > 0)
        .map((d) => ({ value: d.id, label: d.label, group: d.room }))
        .sort(byLabel),
      // Grouped Common / More / Advanced Options — nothing the hub reports is
      // hidden, it is only sorted by how likely it is to be wanted.
      commands: selected ? commandOptions(selected) : [],
      // Whether each chosen command takes a value at all, and what it accepts.
      // Without this the panel offers the same free-text box for "on" as for
      // "setColorTemperature", and a value the hub ignores looks like a bug.
      arg: arg ?? null,
      longPressArg: longPressArg ?? null,
      // What the typed-in list actually parses to, in press order. "25, 50 100"
      // silently becomes a single value; echoing the result is the only way the
      // user finds out before the key misbehaves. Sorted because that is the
      // order nextCycleValue walks, not the order they were typed.
      cycle: parseCycleValues(settings.cycleValues).sort((a, b) => a - b),
      preview: this.preview(settings),
    });

    // The panel renders immediately from bulk data; the arg boxes narrow from
    // free text to a real range or enum when the per-device fetch lands.
    if (refine && selected && !details) {
      const pushed = settings;
      void hub.deviceDetails(selected.id).then(() => this.#sendOptions(action, pushed, false));
    }
  }

  protected override bind(
    settings: DeviceControlSettings,
    setImage: (image: string) => void,
  ): () => void {
    const options = {
      customIcon: settings.customIcon,
      iconStyle: settings.iconStyle,
      accentStyle: settings.accentStyle,
      accentColor: settings.accentColor,
      gaugeStyle: settings.gaugeStyle,
      textSize: Number(settings.textSize) || undefined,
    };

    if (!settings.deviceId) {
      setImage(renderIcon(deviceIconState(undefined, "unconfigured", options)));
      return () => {};
    }

    const draw = (device: Device | undefined, status = hub.status) =>
      setImage(renderIcon(deviceIconState(device, status, options)));

    const unsubscribe = hub.subscribe(settings.deviceId, draw);
    draw(hub.device(settings.deviceId));
    return unsubscribe;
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
      await ev.action.showAlert();
      return;
    }

    const ok = await hub.send(settings.deviceId, press.command, press.value);
    if (!ok) await ev.action.showAlert();
  }
}
