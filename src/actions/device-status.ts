import streamDeck, {
  action,
  SingletonAction,
  type DidReceiveSettingsEvent,
  type SendToPluginEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import type { Device } from "../hubitat/types";
import { deviceIconState, renderIcon } from "../render/icon";

export type DeviceStatusSettings = {
  deviceId?: string;
  attribute?: string;
  decimals?: number;
  customIcon?: string;
};

export function attributesFor(device: Device): string[] {
  return Object.keys(device.attributes).sort();
}

@action({ UUID: "com.hubitatdeck.plugin.device-status" })
export class DeviceStatus extends SingletonAction<DeviceStatusSettings> {
  /** One unsubscribe per visible key, so nothing leaks across willDisappear. */
  readonly #subscriptions = new Map<string, () => void>();

  override onWillAppear(ev: WillAppearEvent<DeviceStatusSettings>): void {
    this.#bind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  override onWillDisappear(ev: WillDisappearEvent<DeviceStatusSettings>): void {
    this.#subscriptions.get(ev.action.id)?.();
    this.#subscriptions.delete(ev.action.id);
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<DeviceStatusSettings>): void {
    this.#bind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  // Read-only by design: no onKeyDown, no onKeyUp, no hub.send anywhere here.

  /** The property inspector asks for the device list; the plugin already has it. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, DeviceStatusSettings>,
  ): Promise<void> {
    if (ev.payload?.event !== "getDevices") return;

    const settings = await ev.action.getSettings();
    const selected = settings.deviceId ? hub.device(settings.deviceId) : undefined;

    await streamDeck.ui.sendToPropertyInspector({
      event: "devices",
      status: hub.status,
      devices: hub
        .devices()
        .map((d) => ({ value: d.id, label: d.label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      attributes: selected ? attributesFor(selected).map((a) => ({ value: a, label: a })) : [],
    });
  }

  #bind(id: string, settings: DeviceStatusSettings, setImage: (image: string) => void): void {
    this.#subscriptions.get(id)?.();
    this.#subscriptions.delete(id);

    if (!settings.deviceId || !settings.attribute) {
      setImage(renderIcon(deviceIconState(undefined, "unconfigured", { customIcon: settings.customIcon })));
      return;
    }

    const options = {
      attribute: settings.attribute,
      decimals: Number(settings.decimals) || 0,
      customIcon: settings.customIcon,
    };
    const draw = (device: Device | undefined, status = hub.status) =>
      setImage(renderIcon(deviceIconState(device, status, options)));

    this.#subscriptions.set(id, hub.subscribe(settings.deviceId, draw));
    draw(hub.device(settings.deviceId));
  }
}
