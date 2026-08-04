import streamDeck, { action, type KeyUpEvent, type SendToPluginEvent } from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { activate, looksStale, options, validate, type HubTarget } from "../hubitat/target";
import type { ConnectionStatus } from "../hubitat/types";
import { renderIcon, statusIconState, type IconState } from "../render/icon";
import { RenderedAction } from "./rendered-action";

export type HubControlSettings = {
  target?: HubTarget;
  /** Mode id, HSM state, or scene device id, depending on target. */
  value?: string;
  customIcon?: string;
};

function iconState(status: ConnectionStatus, settings: HubControlSettings): IconState {
  const { target, value, customIcon } = settings;

  const failure = statusIconState(status, customIcon);
  if (failure) return failure;
  if (!target || !value) return { kind: "unconfigured", customIcon };

  if (looksStale(target, value, status)) return { kind: "missing", customIcon };
  return { kind: "ok", on: true, customIcon };
}

@action({ UUID: "com.hubitatdeck.plugin.hub-control" })
export class HubControl extends RenderedAction<HubControlSettings> {
  override async onKeyUp(ev: KeyUpEvent<HubControlSettings>): Promise<void> {
    const { target, value } = ev.payload.settings;
    if (!target || !value || !(await validate(target, value))) {
      await ev.action.showAlert();
      return;
    }

    const ok = await activate(target, value);
    await (ok ? ev.action.showOk() : ev.action.showAlert());
  }

  /** The property inspector asks for mode/HSM/scene options; the plugin already has them. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, HubControlSettings>,
  ): Promise<void> {
    if (ev.payload?.event !== "getTargets") return;

    await streamDeck.ui.sendToPropertyInspector({
      event: "targets",
      status: hub.status,
      mode: await options("mode"),
      hsm: await options("hsm"),
      scene: await options("scene"),
    });
  }

  /** Unlike Device Control/Status there is no single device to watch here —
   *  the key only reflects hub connection status — but that status still
   *  changes while the key is showing, so it still needs a live subscription. */
  protected override bind(
    settings: HubControlSettings,
    setImage: (image: string) => void,
  ): () => void {
    const draw = (status: ConnectionStatus = hub.status) =>
      setImage(renderIcon(iconState(status, settings)));

    const unsubscribe = hub.onStatus(draw);
    draw();
    return unsubscribe;
  }
}
