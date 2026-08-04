import streamDeck, { action, type SendToPluginEvent } from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import type { Device } from "../hubitat/types";
import { deviceIconState, renderIcon } from "../render/icon";
import { RenderedAction } from "./rendered-action";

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
export class DeviceStatus extends RenderedAction<DeviceStatusSettings> {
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

  protected override bind(
    settings: DeviceStatusSettings,
    setImage: (image: string) => void,
  ): () => void {
    if (!settings.deviceId || !settings.attribute) {
      setImage(renderIcon(deviceIconState(undefined, "unconfigured", { customIcon: settings.customIcon })));
      return () => {};
    }

    const options = {
      attribute: settings.attribute,
      decimals: Number(settings.decimals) || 0,
      customIcon: settings.customIcon,
    };
    const draw = (device: Device | undefined, status = hub.status) =>
      setImage(renderIcon(deviceIconState(device, status, options)));

    const unsubscribe = hub.subscribe(settings.deviceId, draw);
    draw(hub.device(settings.deviceId));
    return unsubscribe;
  }
}
