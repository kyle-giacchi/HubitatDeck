import streamDeck, {
  action,
  SingletonAction,
  type DidReceiveSettingsEvent,
  type KeyUpEvent,
  type SendToPluginEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";

import { hub } from "../hubitat/hub";
import type { ConnectionStatus, Device } from "../hubitat/types";
import { renderIcon, type IconState } from "../render/icon";

export type HubControlSettings = {
  target?: "mode" | "hsm" | "scene";
  /** Mode id, HSM state, or scene device id, depending on target. */
  value?: string;
  customIcon?: string;
};

/** The exact strings Hubitat's /hsm/{state} endpoint accepts. */
export const HSM_STATES = [
  { value: "armAway", label: "Arm Away" },
  { value: "armHome", label: "Arm Home" },
  { value: "armNight", label: "Arm Night" },
  { value: "disarm", label: "Disarm" },
];

/** Hubitat scene activators are switches whose driver name mentions "Scene". */
export function isSceneDevice(device: Device): boolean {
  return /scene/i.test(device.name) && device.commands.includes("on");
}

/** Sync scene-membership check: usable both from the (necessarily sync)
 *  `#iconState` and from `belongsToTarget`'s hub-write guard. Only meaningful
 *  once the device store has actually loaded — callers must check
 *  `hub.status` themselves before trusting a `false` here as "not a scene"
 *  rather than "not loaded yet". */
function isKnownScene(value: string): boolean {
  const device = hub.device(value);
  return device !== undefined && isSceneDevice(device);
}

/** A stale `value` left over from a different `target` (mode ids, HSM states,
 *  and scene device ids all overlap in shape — small strings/integers) must
 *  never reach the hub as if it still meant what it used to. The PI clears
 *  `value` on a target switch, but that is a UI nicety, not a trust boundary:
 *  this is the guard that actually stops a mismatched press from acting on
 *  an unrelated device. */
async function belongsToTarget(
  target: NonNullable<HubControlSettings["target"]>,
  value: string,
): Promise<boolean> {
  if (target === "hsm") return HSM_STATES.some((s) => s.value === value);
  if (target === "mode") return (await hub.modes()).some((m) => m.id === value);
  // The device store only fills in once the first refresh() resolves; right
  // after configure() (status "connecting") every id looks unknown, which
  // would wrongly reject a value the hub might well accept. Let it through
  // and leave the hub's own response as the source of truth in that window
  // — this mirrors pre-guard behaviour exactly when the store isn't loaded.
  if (hub.status === "connecting") return true;
  return isKnownScene(value);
}

@action({ UUID: "com.hubitatdeck.plugin.hub-control" })
export class HubControl extends SingletonAction<HubControlSettings> {
  /** One unsubscribe per visible key, so nothing leaks across willDisappear.
   *  Unlike Device Control/Status, there is no single device to subscribe to
   *  here — the key only reflects hub connection status — but that status can
   *  still change (e.g. go offline) while the key is showing, so it still
   *  needs a live subscription and a matching release. */
  readonly #subscriptions = new Map<string, () => void>();

  override onWillAppear(ev: WillAppearEvent<HubControlSettings>): void {
    this.#bind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  override onWillDisappear(ev: WillDisappearEvent<HubControlSettings>): void {
    this.#subscriptions.get(ev.action.id)?.();
    this.#subscriptions.delete(ev.action.id);
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<HubControlSettings>): void {
    this.#bind(ev.action.id, ev.payload.settings, (image) => void ev.action.setImage(image));
  }

  override async onKeyUp(ev: KeyUpEvent<HubControlSettings>): Promise<void> {
    const { target, value } = ev.payload.settings;
    if (!target || !value) {
      await ev.action.showAlert();
      return;
    }
    if (!(await belongsToTarget(target, value))) {
      await ev.action.showAlert();
      return;
    }

    const ok =
      target === "mode"
        ? await hub.setMode(value)
        : target === "hsm"
          ? await hub.setHsm(value)
          : await hub.send(value, "on");

    await (ok ? ev.action.showOk() : ev.action.showAlert());
  }

  /** The property inspector asks for mode/HSM/scene options; the plugin already has them. */
  override async onSendToPlugin(
    ev: SendToPluginEvent<{ event?: string }, HubControlSettings>,
  ): Promise<void> {
    if (ev.payload?.event !== "getTargets") return;

    const modes = await hub.modes();
    await streamDeck.ui.sendToPropertyInspector({
      event: "targets",
      status: hub.status,
      mode: modes.map((m) => ({ value: m.id, label: m.name })),
      hsm: HSM_STATES,
      scene: hub
        .devices()
        .filter(isSceneDevice)
        .map((d) => ({ value: d.id, label: d.label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    });
  }

  #bind(id: string, settings: HubControlSettings, setImage: (image: string) => void): void {
    this.#subscriptions.get(id)?.();
    this.#subscriptions.delete(id);

    const draw = (status: ConnectionStatus = hub.status) =>
      setImage(renderIcon(this.#iconState(status, settings)));

    this.#subscriptions.set(id, hub.onStatus(draw));
    draw();
  }

  #iconState(status: ConnectionStatus, settings: HubControlSettings): IconState {
    if (status === "unconfigured") return { kind: "unconfigured", customIcon: settings.customIcon };
    if (status === "unauthorized") return { kind: "unauthorized", customIcon: settings.customIcon };
    if (status === "offline") return { kind: "offline", customIcon: settings.customIcon };

    const { target, value, customIcon } = settings;
    if (!target || !value) return { kind: "unconfigured", customIcon };

    // Deliberately synchronous, cheap checks only — #iconState must never
    // fetch. HSM_STATES is a static array and the device store is
    // synchronous once loaded, so a stale hsm/scene value can be flagged
    // immediately. A stale mode id would need hub.modes() (a live request),
    // which does not belong here; a mismatched mode still renders "ok" and
    // is only caught for real when the key is actually pressed.
    const mismatched =
      target === "hsm"
        ? !HSM_STATES.some((s) => s.value === value)
        : target === "scene" && status === "online"
          ? !isKnownScene(value)
          : false;

    if (mismatched) return { kind: "missing", customIcon };
    return { kind: "ok", on: true, customIcon };
  }
}
