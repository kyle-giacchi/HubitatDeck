import { action, type KeyUpEvent } from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { byLabel } from "../hubitat/store";
import type { Device } from "../hubitat/types";
import { toggleCommand } from "./base";
import { DeviceKey, type KeySettings, type PanelAction } from "./rendered-action";

export type SimpleSwitchSettings = Pick<
  KeySettings,
  "deviceId" | "customIcon" | "iconStyle" | "accentStyle" | "accentColor" | "borderStyle"
>;

/** A pure button (no Switch/Lock) — grouped above everything else in the
 *  device picker, per the "button type first" sort the action promises. */
function isButtonType(device: Device): boolean {
  return (
    !device.capabilities.includes("Switch") &&
    !device.capabilities.includes("Lock") &&
    device.capabilities.includes("PushableButton")
  );
}

/** Automatic styling already does the right thing here: glyphFor's
 *  BY_CAPABILITY table picks switchOff/On or lock for Switch/Lock devices and
 *  falls to "button" for a pure PushableButton — so no iconOptions override. */
@action({ UUID: "com.hubitatdeck.plugin.simple-switch" })
export class SimpleSwitch extends DeviceKey<SimpleSwitchSettings> {
  override async onKeyUp(ev: KeyUpEvent<SimpleSwitchSettings>): Promise<void> {
    const { deviceId } = ev.payload.settings;
    const device = deviceId ? hub.device(deviceId) : undefined;
    const command = device ? toggleCommand(device) : undefined;

    if (!deviceId || !command) {
      await ev.action.showAlert();
      return;
    }

    await this.feedback(ev.action, await hub.send(deviceId, command));
  }

  protected override async sendOptions(
    _action: PanelAction<SimpleSwitchSettings>,
    settings: SimpleSwitchSettings,
  ): Promise<void> {
    await this.push(settings, {
      event: "devices",
      devices: hub
        .devices()
        .filter((d) => toggleCommand(d) !== undefined)
        .map((d) => ({
          value: d.id,
          label: d.label,
          group: isButtonType(d) ? "Buttons" : "On / Off",
        }))
        .sort(byLabel),
    });
  }
}
