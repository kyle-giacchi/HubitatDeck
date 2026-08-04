import streamDeck, {
  action,
  type DidReceiveSettingsEvent,
  type KeyUpEvent,
  type SendToPluginEvent,
} from "@elgato/streamdeck";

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

  /** The property inspector asks for mode/HSM/scene options; the plugin already
   *  has them. "refresh" is the same request with a re-read of the hub first. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, HubControlSettings>,
  ): Promise<void> {
    await super.onSendToPlugin(ev);
    const event = ev.payload?.event;
    if (event !== "getTargets" && event !== "refresh") return;
    await this.#sendOptions(await ev.action.getSettings());
  }

  /** Which list the "Set To" select should show depends on the target just
   *  picked, and Stream Deck does not echo the panel's own setSettings back to
   *  it — only here. So the panel cannot re-request; the plugin has to push. */
  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<HubControlSettings>): void {
    super.onDidReceiveSettings(ev);
    void this.#sendOptions(ev.payload.settings);
  }

  /** What the hub is set to right now, so "Set To" is a choice against a known
   *  starting point rather than a guess. Only asked of the target in view:
   *  /hsm is a live request, and this runs on every settings change. Scenes
   *  have no "current" — a scene is fired, not held. */
  async #currentValue(target: HubTarget | undefined): Promise<string> {
    if (target === "hsm") return await hub.hsm();
    if (target === "scene") return "";
    return (await hub.modes()).find((m) => m.active)?.name ?? "";
  }

  async #sendOptions(settings: HubControlSettings): Promise<void> {
    await streamDeck.ui.sendToPropertyInspector({
      event: "targets",
      status: hub.status,
      settings,
      mode: await options("mode"),
      hsm: await options("hsm"),
      scene: await options("scene"),
      current: await this.#currentValue(settings.target ?? "mode"),
      preview: this.preview(settings),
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
