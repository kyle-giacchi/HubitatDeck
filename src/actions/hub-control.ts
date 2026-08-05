import { action, type KeyUpEvent } from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { activate, looksStale, options, validate, type HubTarget } from "../hubitat/target";
import type { ConnectionStatus } from "../hubitat/types";
import { renderIcon, statusIconState, type IconState } from "../render/icon";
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

    await this.feedback(ev.action, await activate(target, value));
  }

  /** What the hub is set to right now, so "Set To" is a choice against a known
   *  starting point rather than a guess. Only asked of the target in view:
   *  /hsm is a live request, and this runs on every settings change. */
  async #currentValue(target: HubTarget | undefined): Promise<string> {
    if (target === "hsm") return await hub.hsm();
    return (await hub.modes()).find((m) => m.active)?.name ?? "";
  }

  protected override async sendOptions(
    _panel: PanelAction<HubControlSettings>,
    settings: HubControlSettings,
  ): Promise<void> {
    await this.push(settings, {
      event: "targets",
      mode: await options("mode"),
      hsm: await options("hsm"),
      current: await this.#currentValue(settings.target ?? "mode"),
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
