import { action, type KeyUpEvent } from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { byLabel } from "../hubitat/store";
import { isSceneDevice } from "../hubitat/target";
import type { IconOptions } from "../render/icon";
import { DeviceKey, type KeySettings, type PanelAction } from "./rendered-action";

export type ActivateSceneSettings = Pick<
  KeySettings,
  "deviceId" | "customIcon" | "iconStyle" | "accentStyle" | "accentColor" | "borderStyle"
>;

@action({ UUID: "com.hubitatdeck.plugin.activate-scene" })
export class ActivateScene extends DeviceKey<ActivateSceneSettings> {
  override async onKeyUp(ev: KeyUpEvent<ActivateSceneSettings>): Promise<void> {
    const { deviceId } = ev.payload.settings;
    if (!deviceId) {
      await ev.action.showAlert();
      return;
    }

    await this.feedback(ev.action, await hub.send(deviceId, "on"));
  }

  /** Every target here is a scene device, which also carries Switch — the
   *  generic capability lookup would show On/Off instead. Default straight to
   *  the scene glyph rather than routing through it. */
  protected override iconOptions(settings: ActivateSceneSettings, title: string): IconOptions {
    return { ...super.iconOptions(settings, title), iconStyle: settings.iconStyle || "scene" };
  }

  protected override async sendOptions(
    _action: PanelAction<ActivateSceneSettings>,
    settings: ActivateSceneSettings,
  ): Promise<void> {
    await this.push(settings, {
      event: "devices",
      devices: hub
        .devices()
        .filter(isSceneDevice)
        .map((d) => ({ value: d.id, label: d.label, group: d.room }))
        .sort(byLabel),
    });
  }
}
