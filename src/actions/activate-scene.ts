import streamDeck, {
  action,
  type DidReceiveSettingsEvent,
  type KeyUpEvent,
  type SendToPluginEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { byLabel } from "../hubitat/store";
import { isSceneDevice } from "../hubitat/target";
import type { Device } from "../hubitat/types";
import { deviceIconState, renderIcon } from "../render/icon";
import { RenderedAction } from "./rendered-action";

export type ActivateSceneSettings = {
  deviceId?: string;
  customIcon?: string;
  iconStyle?: string;
  accentStyle?: string;
  accentColor?: string;
};

@action({ UUID: "com.hubitatdeck.plugin.activate-scene" })
export class ActivateScene extends RenderedAction<ActivateSceneSettings> {
  override async onKeyUp(ev: KeyUpEvent<ActivateSceneSettings>): Promise<void> {
    const { deviceId } = ev.payload.settings;
    if (!deviceId) {
      await ev.action.showAlert();
      return;
    }

    const ok = await hub.send(deviceId, "on");
    await (ok ? ev.action.showOk() : ev.action.showAlert());
  }

  /** The property inspector asks for the device list; the plugin already has
   *  it. "refresh" is the same request with a re-read of the hub first. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, ActivateSceneSettings>,
  ): Promise<void> {
    await super.onSendToPlugin(ev);
    const event = ev.payload?.event;
    if (event !== "getDevices" && event !== "refresh") return;
    await this.#sendOptions(await ev.action.getSettings());
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<ActivateSceneSettings>): void {
    super.onDidReceiveSettings(ev);
    void this.#sendOptions(ev.payload.settings);
  }

  async #sendOptions(settings: ActivateSceneSettings): Promise<void> {
    await streamDeck.ui.sendToPropertyInspector({
      event: "devices",
      status: hub.status,
      settings,
      devices: hub
        .devices()
        .filter(isSceneDevice)
        .map((d) => ({ value: d.id, label: d.label, group: d.room }))
        .sort(byLabel),
      preview: this.preview(settings),
    });
  }

  protected override bind(
    settings: ActivateSceneSettings,
    setImage: (image: string) => void,
    title = "",
  ): () => void {
    if (!settings.deviceId) {
      setImage(renderIcon(deviceIconState(undefined, "unconfigured", { customIcon: settings.customIcon })));
      return () => {};
    }

    const options = {
      customIcon: settings.customIcon,
      // Every target here is a scene device, which also carries Switch — the
      // generic capability lookup would show On/Off instead. Default straight
      // to the scene glyph rather than routing through it.
      iconStyle: settings.iconStyle || "scene",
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
