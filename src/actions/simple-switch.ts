import streamDeck, {
  action,
  type DidReceiveSettingsEvent,
  type KeyUpEvent,
  type SendToPluginEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { byLabel } from "../hubitat/store";
import type { Device } from "../hubitat/types";
import { deviceIconState, renderIcon } from "../render/icon";
import { toggleCommand } from "./base";
import { RenderedAction } from "./rendered-action";

export type SimpleSwitchSettings = {
  deviceId?: string;
  customIcon?: string;
  iconStyle?: string;
  accentStyle?: string;
  accentColor?: string;
};

/** A pure button (no Switch/Lock) — grouped above everything else in the
 *  device picker, per the "button type first" sort the action promises. */
function isButtonType(device: Device): boolean {
  return (
    !device.capabilities.includes("Switch") &&
    !device.capabilities.includes("Lock") &&
    device.capabilities.includes("PushableButton")
  );
}

@action({ UUID: "com.hubitatdeck.plugin.simple-switch" })
export class SimpleSwitch extends RenderedAction<SimpleSwitchSettings> {
  override async onKeyUp(ev: KeyUpEvent<SimpleSwitchSettings>): Promise<void> {
    const { deviceId } = ev.payload.settings;
    const device = deviceId ? hub.device(deviceId) : undefined;
    const command = device ? toggleCommand(device) : undefined;

    if (!deviceId || !command) {
      await ev.action.showAlert();
      return;
    }

    const ok = await hub.send(deviceId, command);
    if (!ok) await ev.action.showAlert();
  }

  /** The property inspector asks for the device list; the plugin already has
   *  it. "refresh" is the same request with a re-read of the hub first. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, SimpleSwitchSettings>,
  ): Promise<void> {
    await super.onSendToPlugin(ev);
    const event = ev.payload?.event;
    if (event !== "getDevices" && event !== "refresh") return;
    await this.#sendOptions(await ev.action.getSettings());
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<SimpleSwitchSettings>): void {
    super.onDidReceiveSettings(ev);
    void this.#sendOptions(ev.payload.settings);
  }

  async #sendOptions(settings: SimpleSwitchSettings): Promise<void> {
    await streamDeck.ui.sendToPropertyInspector({
      event: "devices",
      status: hub.status,
      settings,
      devices: hub
        .devices()
        .filter((d) => toggleCommand(d) !== undefined)
        .map((d) => ({ value: d.id, label: d.label, group: isButtonType(d) ? "Buttons" : "On / Off" }))
        .sort(byLabel),
      preview: this.preview(settings),
    });
  }

  protected override bind(
    settings: SimpleSwitchSettings,
    setImage: (image: string) => void,
    title = "",
  ): () => void {
    if (!settings.deviceId) {
      setImage(
        renderIcon(deviceIconState(undefined, "unconfigured", { customIcon: settings.customIcon })),
      );
      return () => {};
    }

    const options = {
      customIcon: settings.customIcon,
      // Automatic already does the right thing here: glyphFor's BY_CAPABILITY
      // table picks switchOff/On or lock for Switch/Lock devices and falls to
      // "button" for a pure PushableButton — no forced default needed.
      iconStyle: settings.iconStyle,
      accentStyle: settings.accentStyle,
      accentColor: settings.accentColor,
      showName: title.trim() === "",
    };
    const draw = (device: Device | undefined, status = hub.status) =>
      setImage(renderIcon(deviceIconState(device, status, options)));

    const unsubscribe = hub.subscribe(settings.deviceId, draw);
    draw(hub.device(settings.deviceId));
    return unsubscribe;
  }
}
