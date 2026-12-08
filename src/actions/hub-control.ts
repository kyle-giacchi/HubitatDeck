import { action, type KeyUpEvent } from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { activate, current, keyState, targetList, validate, type HubTarget } from "../hubitat/target";
import type { ConnectionStatus } from "../hubitat/types";
import { renderIcon, statusIconState, type IconState } from "../render/icon";
import { look } from "../render/look";
import { RenderedAction, type PanelAction } from "./rendered-action";

export type HubControlSettings = {
  target?: HubTarget;
  /** Mode id or HSM state, depending on target. */
  value?: string;
  customIcon?: string;
};

function iconState(status: ConnectionStatus, settings: HubControlSettings): IconState {
  const { target, value, customIcon } = settings;

  const failure = statusIconState(status, customIcon);
  if (failure) return failure;
  if (!target || !value) return { kind: "unconfigured", customIcon };

  const state = keyState(target, value, status);
  if (state === "stale") return { kind: "missing", customIcon };
  const on = state === "lit";
  return { kind: "ok", on, color: on ? look.accentColor : undefined, customIcon };
}

@action({ UUID: "com.hubitatdeck.plugin.hub-control" })
export class HubControl extends RenderedAction<HubControlSettings> {
  override async onKeyUp(ev: KeyUpEvent<HubControlSettings>): Promise<void> {
    const { target, value } = ev.payload.settings;
    if (!target || !value || !(await validate(target, value))) {
      await ev.action.showAlert();
      return;
    }

    await this.feedback(ev.action, await activate(target, value));
  }

  protected override async sendOptions(
    _panel: PanelAction<HubControlSettings>,
    settings: HubControlSettings,
  ): Promise<void> {
    await this.push(settings, {
      event: "targets",
      targets: await targetList(),
      // Only asked of the target in view: it can be a live request.
      current: await current(settings.target ?? "mode"),
    });
  }

  /** Unlike Device Control/Status there is no single device to watch here —
   *  the key reflects hub connection status and whether its mode/HSM state is
   *  the current one — but both change while the key is showing, so it still
   *  needs live subscriptions. */
  protected override bind(
    settings: HubControlSettings,
    setImage: (image: string) => void,
  ): () => void {
    const draw = (status: ConnectionStatus = hub.status) =>
      setImage(renderIcon(iconState(status, settings)));

    const unsubStatus = hub.onStatus(draw);
    const unsubLocation = hub.onLocation(draw);
    draw();
    return () => {
      unsubStatus();
      unsubLocation();
    };
  }
}
