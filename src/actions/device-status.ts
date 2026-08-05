import { action } from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { byLabel } from "../hubitat/store";
import type { Device } from "../hubitat/types";
import type { IconOptions } from "../render/icon";
import { ATTRIBUTE_STYLES } from "../render/style";
import { DeviceKey, type KeySettings, type PanelAction } from "./rendered-action";

export type DeviceStatusSettings = KeySettings & {
  attribute?: string;
  decimals?: number;
  /** "" auto, "deg", "F", or "C" — see `unitFor`. */
  unitStyle?: string;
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
export class DeviceStatus extends DeviceKey<DeviceStatusSettings> {
  // Read-only by design: no onKeyDown, no onKeyUp, no hub.send anywhere here.

  /** The attribute is what this key exists to show, so a device alone is not a
   *  configured key. */
  protected override configured(settings: DeviceStatusSettings): boolean {
    return Boolean(settings.deviceId && settings.attribute);
  }

  protected override iconOptions(settings: DeviceStatusSettings, title: string): IconOptions {
    return {
      ...super.iconOptions(settings, title),
      attribute: settings.attribute,
      decimals: Number(settings.decimals) || 0,
      unitStyle: settings.unitStyle,
    };
  }

  protected override async sendOptions(
    panel: PanelAction<DeviceStatusSettings>,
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
      await panel.setSettings(settings);
    }

    // The reading behind the chosen attribute, so the panel can confirm the
    // device+attribute pair without the user going to look at the key.
    const current =
      selected && settings.attribute ? (selected.attributes[settings.attribute] ?? null) : null;

    // Whether the key prints a number rather than a word. The style table is
    // the authority where it has an entry — `contact` prints "Open" whatever a
    // driver reports — and the reading itself decides for the dozens of fields
    // a weather driver invents. Nothing read yet stays numeric: the attribute
    // could still turn out to be one, and hiding Decimals on a hunch is worse
    // than offering it a moment early.
    const style = settings.attribute ? ATTRIBUTE_STYLES[settings.attribute] : undefined;
    const numeric = style?.labels
      ? false
      : current === null || current === "" || !Number.isNaN(Number(current));

    await this.push(settings, {
      event: "devices",
      numeric,
      devices: hub
        .devices()
        .map((d) => ({ value: d.id, label: d.label, group: d.room }))
        .sort(byLabel),
      attributes: attributes.map((a) => ({ value: a, label: a })),
      current: current === null ? "" : String(current),
    });
  }
}
