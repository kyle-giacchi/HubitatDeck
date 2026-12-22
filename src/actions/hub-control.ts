import streamDeck, {
  action,
  type KeyDownEvent,
  type KeyUpEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import { activate, current, keyState, targetList, validate, type HubTarget } from "../hubitat/target";
import type { ConnectionStatus } from "../hubitat/types";
import { renderIcon, statusIconState, type IconState } from "../render/icon";
import { look } from "../render/look";
import { createPressTimer } from "../render/press-timer";
import { RenderedAction, type PanelAction } from "./rendered-action";

export type HubControlSettings = {
  target?: HubTarget;
  /** Mode id or HSM state, depending on target. */
  value?: string;
  customIcon?: string;
  /** Act only on a long press; ignored in a multi-action, where nobody can hold. */
  holdToConfirm?: boolean;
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
  readonly #timers = new Map<string, ReturnType<typeof createPressTimer>>();

  override onWillDisappear(ev: WillDisappearEvent<HubControlSettings>): void {
    super.onWillDisappear(ev);
    this.#timers.get(ev.action.id)?.cancel();
    this.#timers.delete(ev.action.id);
  }

  override onKeyDown(ev: KeyDownEvent<HubControlSettings>): void {
    // A keyUp that never arrived must not leave its timer to fire later.
    this.#timers.get(ev.action.id)?.cancel();
    const { settings, isInMultiAction } = ev.payload;
    if (!settings.holdToConfirm || isInMultiAction) return;
    const timer = createPressTimer({
      onTap: () => void ev.action.showAlert(),
      onLongPress: () => void this.#activate(ev.action, settings),
    });
    this.#timers.set(ev.action.id, timer);
    timer.down();
  }

  override async onKeyUp(ev: KeyUpEvent<HubControlSettings>): Promise<void> {
    const { settings, isInMultiAction } = ev.payload;
    if (settings.holdToConfirm && !isInMultiAction) {
      this.#timers.get(ev.action.id)?.up();
      return;
    }
    await this.#activate(ev.action, settings);
  }

  async #activate(
    key: KeyUpEvent<HubControlSettings>["action"],
    { target, value }: HubControlSettings,
  ): Promise<void> {
    if (!target || !value || !(await validate(target, value))) {
      await key.showAlert();
      return;
    }

    await this.feedback(key, await activate(target, value));
  }

  protected override async sendOptions(
    _panel: PanelAction<HubControlSettings>,
    settings: HubControlSettings,
  ): Promise<void> {
    const open = streamDeck.ui.action?.id;
    const targets = await targetList();
    // Only asked of the target in view: it can be a live request.
    const now = await current(settings.target ?? "mode");
    // A slow hub: the user may be on another key's panel by now, and that panel
    // would save these settings as its own.
    if (streamDeck.ui.action?.id !== open) return;
    await this.push(settings, { event: "targets", targets, current: now });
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
