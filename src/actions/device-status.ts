import streamDeck, {
  action,
  type DidReceiveSettingsEvent,
  type SendToPluginEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { byLabel } from "../hubitat/store";
import type { Device } from "../hubitat/types";
import { deviceIconState, renderIcon } from "../render/icon";
import { ATTRIBUTE_STYLES } from "../render/style";
import { RenderedAction } from "./rendered-action";

export type DeviceStatusSettings = {
  deviceId?: string;
  attribute?: string;
  decimals?: number;
  customIcon?: string;
  iconStyle?: string;
  accentStyle?: string;
  accentColor?: string;
  gaugeStyle?: string;
  textStyle?: string;
  textSize?: number;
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

@action({ UUID: "com.hubitatdeck.plugin.device-status" })
export class DeviceStatus extends RenderedAction<DeviceStatusSettings> {
  // Read-only by design: no onKeyDown, no onKeyUp, no hub.send anywhere here.

  /** The property inspector asks for the device list; the plugin already has
   *  it. "refresh" is the same request with a re-read of the hub first. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, DeviceStatusSettings>,
  ): Promise<void> {
    await super.onSendToPlugin(ev);
    const event = ev.payload?.event;
    if (event !== "getDevices" && event !== "refresh") return;
    await this.#sendOptions(ev.action, await ev.action.getSettings());
  }

  /** The attribute list depends on the device just picked, and Stream Deck does
   *  not echo the panel's own setSettings back to it — only here. So the panel
   *  cannot re-request; the plugin has to push. */
  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<DeviceStatusSettings>): void {
    super.onDidReceiveSettings(ev);
    void this.#sendOptions(ev.action, ev.payload.settings);
  }

  async #sendOptions(
    action: { setSettings(settings: DeviceStatusSettings): Promise<void> },
    settings: DeviceStatusSettings,
  ): Promise<void> {
    const selected = settings.deviceId ? hub.device(settings.deviceId) : undefined;
    const attributes = selected ? attributesFor(selected) : [];

    // Picking a new device leaves the old attribute saved, and the select
    // re-applies it — so the panel keeps showing an attribute the new device
    // does not have. Only prune when the device is actually known: a hub blip
    // empties the store and must not wipe a working key.
    if (selected && settings.attribute && !attributes.includes(settings.attribute)) {
      settings = { ...settings, attribute: undefined };
      await action.setSettings(settings);
    }

    // The reading behind the chosen attribute, so the panel can confirm the
    // device+attribute pair without the user going to look at the key.
    const current =
      selected && settings.attribute ? (selected.attributes[settings.attribute] ?? null) : null;

    await streamDeck.ui.sendToPropertyInspector({
      event: "devices",
      status: hub.status,
      settings,
      devices: hub
        .devices()
        .map((d) => ({ value: d.id, label: d.label, group: d.room }))
        .sort(byLabel),
      attributes: attributes.map((a) => ({ value: a, label: a })),
      current: current === null ? "" : String(current),
      preview: this.preview(settings),
    });
  }

  protected override bind(
    settings: DeviceStatusSettings,
    setImage: (image: string) => void,
    title = "",
  ): () => void {
    if (!settings.deviceId || !settings.attribute) {
      setImage(renderIcon(deviceIconState(undefined, "unconfigured", { customIcon: settings.customIcon })));
      return () => {};
    }

    const options = {
      attribute: settings.attribute,
      decimals: Number(settings.decimals) || 0,
      customIcon: settings.customIcon,
      iconStyle: settings.iconStyle,
      accentStyle: settings.accentStyle,
      accentColor: settings.accentColor,
      gaugeStyle: settings.gaugeStyle,
      textStyle: settings.textStyle,
      textSize: Number(settings.textSize) || undefined,
      // The user's title wins the bottom strip when they've typed one.
      showName: title.trim() === "",
    };
    const draw = (device: Device | undefined, status = hub.status) =>
      setImage(renderIcon(deviceIconState(device, status, options)));

    const unsubscribe = hub.subscribe(settings.deviceId, draw);
    draw(hub.device(settings.deviceId));
    return unsubscribe;
  }
}
