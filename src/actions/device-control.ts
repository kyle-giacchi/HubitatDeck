import streamDeck, {
  action,
  SingletonAction,
  type DidReceiveSettingsEvent,
  type KeyDownEvent,
  type KeyUpEvent,
  type SendToPluginEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import type { Device } from "../hubitat/types";
import { deviceIconState, renderIcon } from "../render/icon";
import { createPressTimer } from "../render/press-timer";
import { commandsFor, nextCycleValue, toggleCommand } from "./base";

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
};

const LEVEL_COMMANDS = new Set(["setLevel", "setPosition", "setSaturation"]);

function clamp(command: string, value: string | number | undefined): string | number | undefined {
  if (value === undefined || !LEVEL_COMMANDS.has(command)) return value;
  const n = Number(value);
  return Number.isNaN(n) ? value : Math.min(Math.max(n, 0), 100);
}

function parseCycleValues(raw: string | undefined): number[] {
  return (raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "") // Number("") is 0, not NaN — an empty entry must not become a phantom "0".
    .map(Number)
    .filter((n) => !Number.isNaN(n));
}

/** Hubitat's numeric setters name their readback attribute after the command
 *  itself: setLevel -> level, setPosition -> position, setColorTemperature ->
 *  colorTemperature. Cycling must read the attribute the configured command
 *  actually controls, not always "level". */
function attributeForCommand(command: string): string {
  if (!command.startsWith("set") || command.length <= 3) return command;
  return command[3].toLowerCase() + command.slice(4);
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
export class DeviceControl extends SingletonAction<DeviceControlSettings> {
  /** One unsubscribe per visible key, so nothing leaks across willDisappear. */
  readonly #subscriptions = new Map<string, () => void>();
  readonly #timers = new Map<string, ReturnType<typeof createPressTimer>>();

  override onWillAppear(ev: WillAppearEvent<DeviceControlSettings>): void {
    this.#bind(ev.action.id, ev.payload.settings, (state) => void ev.action.setImage(state));
  }

  override onWillDisappear(ev: WillDisappearEvent<DeviceControlSettings>): void {
    this.#subscriptions.get(ev.action.id)?.();
    this.#subscriptions.delete(ev.action.id);
    this.#timers.get(ev.action.id)?.cancel();
    this.#timers.delete(ev.action.id);
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<DeviceControlSettings>): void {
    this.#bind(ev.action.id, ev.payload.settings, (state) => void ev.action.setImage(state));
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

  /** The property inspector asks for the device list; the plugin already has it. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, DeviceControlSettings>,
  ): Promise<void> {
    if (ev.payload?.event !== "getDevices") return;

    const settings = await ev.action.getSettings();
    const selected = settings.deviceId ? hub.device(settings.deviceId) : undefined;

    await streamDeck.ui.sendToPropertyInspector({
      event: "devices",
      status: hub.status,
      devices: hub
        .devices()
        .filter((d) => commandsFor(d).length > 0)
        .map((d) => ({ value: d.id, label: d.label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      commands: selected ? commandsFor(selected).map((c) => ({ value: c, label: c })) : [],
    });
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

  #bind(
    id: string,
    settings: DeviceControlSettings,
    setImage: (image: string) => void,
  ): void {
    this.#subscriptions.get(id)?.();
    this.#subscriptions.delete(id);

    if (!settings.deviceId) {
      setImage(renderIcon(deviceIconState(undefined, "unconfigured", { customIcon: settings.customIcon })));
      return;
    }

    const draw = (device: Device | undefined, status = hub.status) =>
      setImage(renderIcon(deviceIconState(device, status, { customIcon: settings.customIcon })));

    const unsubscribe = hub.subscribe(settings.deviceId, draw);
    this.#subscriptions.set(id, unsubscribe);
    draw(hub.device(settings.deviceId));
  }
}
